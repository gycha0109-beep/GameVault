import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import test from "node:test";
import { setTimeout as delay } from "node:timers/promises";

const port = Number(process.env.MOCK_PORT ?? "3000");
assert(Number.isInteger(port) && port > 0 && port < 65536, "MOCK_PORT must be a TCP port");
const origin = `http://127.0.0.1:${port}`;
const collection = "/api/mock/stream-groups/sg-mock-smoke/sessions";

function request(path, options) {
  return fetch(`${origin}${path}`, {
    redirect: "error",
    signal: AbortSignal.timeout(5000),
    ...options,
  });
}

function post(body) {
  return request(collection, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body,
  });
}

async function readMock(response, status) {
  assert.equal(response.status, status);
  assert.equal(response.headers.get("x-gamevault-mode"), "MOCK");
  assert.equal(response.headers.get("cache-control"), "no-store");
  const body = await response.json();
  assert.equal(body.mode, "MOCK");
  return body;
}

async function waitForStatus(path, expected) {
  const deadline = performance.now() + 5000;
  let session;
  do {
    ({ session } = await readMock(await request(path), 200));
    if (session.status === expected) return session;
    await delay(50);
  } while (performance.now() < deadline);
  assert.fail(`expected ${expected}, saw ${session.status}`);
}

test("홈 화면에서 로컬 MOCK과 세션 제어를 표시한다", async () => {
  const response = await request("/");
  assert.equal(response.status, 200);
  const html = await response.text();
  for (const label of ["MOCK", "세션 시작", "상태 조회", "세션 종료"]) {
    assert.ok(html.includes(label), label);
  }
});

test("HTTP 시작, 조회, 중복, 충돌, 종료, 종료 후 재시도", async () => {
  const payload = {
    applicationIdentifier: "a-mock-smoke",
    protocol: "WebRTC",
    signalRequest: "NO_CLIENT_CONNECTION",
    clientToken: randomUUID(),
  };
  const body = JSON.stringify(payload);
  const created = await readMock(await post(body), 201);
  assert.equal(created.session.status, "ACTIVATING");
  assert.equal(created.session.protocol, "WebRTC");
  assert.equal(created.replayed, false);

  const id = created.session.streamSessionIdentifier;
  const path = `${collection}/${encodeURIComponent(id)}`;
  const replay = await readMock(await post(body), 200);
  assert.equal(replay.replayed, true);
  assert.equal(replay.session.streamSessionIdentifier, id);

  const changed = JSON.stringify({ ...payload, applicationIdentifier: "a-different" });
  assert.equal((await readMock(await post(changed), 409)).error.code, "TOKEN_CONFLICT");

  assert.equal((await waitForStatus(path, "ACTIVE")).streamSessionIdentifier, id);
  const stop = await request(path, { method: "DELETE" });
  assert.equal(stop.status, 204);
  assert.equal(stop.headers.get("x-gamevault-mode"), "MOCK");
  assert.equal(await stop.text(), "");

  const ended = await waitForStatus(path, "TERMINATED");
  assert.equal(ended.statusReason, "apiTerminated");
  assert.equal((await request(path, { method: "DELETE" })).status, 204);
  assert.deepEqual((await readMock(await post(body), 200)).session, ended);
});

test("HTTP 잘못된 입력과 없는 세션을 거부한다", async () => {
  const wrongType = await request(collection, { method: "POST", body: "{}" });
  assert.equal((await readMock(wrongType, 400)).error.code, "INVALID_INPUT");
  for (const body of ["{", "[]", JSON.stringify({ clientToken: "too-short" })]) {
    assert.equal((await readMock(await post(body), 400)).error.code, "INVALID_INPUT");
  }

  for (const method of ["GET", "DELETE"]) {
    const missing = await request(`${collection}/missing`, { method });
    assert.equal((await readMock(missing, 404)).error.code, "SESSION_NOT_FOUND");
    const invalid = await request(`${collection}/bad%2Fsession`, { method });
    assert.equal((await readMock(invalid, 400)).error.code, "INVALID_INPUT");
  }
});


function workspaceRequest(userId, path, options = {}) {
  const headers = {
    ...(options.headers ?? {}),
    "x-gamevault-mock-user": userId,
  };
  if (options.body && !headers["Content-Type"]) headers["Content-Type"] = "application/json";
  return request(path, { ...options, headers });
}

async function readWorkspace(response, status) {
  assert.equal(response.status, status);
  assert.equal(response.headers.get("x-gamevault-mode"), "MOCK");
  assert.equal(response.headers.get("cache-control"), "no-store");
  return response.json();
}

test("조직·팀 권한·프로젝트 관리와 조직 간 접근 차단", async () => {
  const owner = await readWorkspace(
    await workspaceRequest("usr-owner", "/api/mock/workspace"),
    200,
  );
  assert.equal(owner.user.id, "usr-owner");
  assert.deepEqual(owner.organizations.map((entry) => entry.organization.id), ["org-demo"]);
  assert.equal(owner.organizations[0].role, "owner");
  assert.equal(owner.organizations[0].projects[0].id, "project-demo");

  const viewer = await readWorkspace(
    await workspaceRequest("usr-viewer", "/api/mock/workspace"),
    200,
  );
  assert.equal(viewer.organizations[0].role, "viewer");
  assert.equal(viewer.organizations[0].availableUsers.length, 0);

  const hidden = await workspaceRequest(
    "usr-other",
    "/api/mock/organizations/org-demo/projects",
  );
  assert.equal((await readWorkspace(hidden, 404)).error.code, "NOT_FOUND");

  const crossProject = await workspaceRequest(
    "usr-owner",
    "/api/mock/organizations/org-demo/projects/project-other",
    { method: "PATCH", body: JSON.stringify({ name: "Cross tenant edit" }) },
  );
  assert.equal((await readWorkspace(crossProject, 404)).error.code, "NOT_FOUND");

  const blockedCreate = await workspaceRequest(
    "usr-viewer",
    "/api/mock/organizations/org-demo/projects",
    { method: "POST", body: JSON.stringify({ name: "Viewer project" }) },
  );
  assert.equal((await readWorkspace(blockedCreate, 403)).error.code, "FORBIDDEN");

  const created = await readWorkspace(
    await workspaceRequest(
      "usr-editor",
      "/api/mock/organizations/org-demo/projects",
      { method: "POST", body: JSON.stringify({ name: "HTTP Demo Game", description: "created through HTTP" }) },
    ),
    201,
  );
  const projectId = created.project.id;
  assert.equal(created.project.name, "HTTP Demo Game");

  const updated = await readWorkspace(
    await workspaceRequest(
      "usr-editor",
      "/api/mock/organizations/org-demo/projects/" + encodeURIComponent(projectId),
      { method: "PATCH", body: JSON.stringify({ name: "HTTP Demo Game Updated" }) },
    ),
    200,
  );
  assert.equal(updated.project.name, "HTTP Demo Game Updated");

  const editorDelete = await workspaceRequest(
    "usr-editor",
    "/api/mock/organizations/org-demo/projects/" + encodeURIComponent(projectId),
    { method: "DELETE" },
  );
  assert.equal((await readWorkspace(editorDelete, 403)).error.code, "FORBIDDEN");

  const deleted = await readWorkspace(
    await workspaceRequest(
      "usr-owner",
      "/api/mock/organizations/org-demo/projects/" + encodeURIComponent(projectId),
      { method: "DELETE" },
    ),
    200,
  );
  assert.equal(deleted.ok, true);

  const added = await readWorkspace(
    await workspaceRequest(
      "usr-owner",
      "/api/mock/organizations/org-demo/members",
      { method: "POST", body: JSON.stringify({ userId: "usr-other", role: "viewer" }) },
    ),
    201,
  );
  assert.equal(added.membership.role, "viewer");

  const changed = await readWorkspace(
    await workspaceRequest(
      "usr-owner",
      "/api/mock/organizations/org-demo/members/usr-other",
      { method: "PATCH", body: JSON.stringify({ role: "editor" }) },
    ),
    200,
  );
  assert.equal(changed.membership.role, "editor");

  const removed = await readWorkspace(
    await workspaceRequest(
      "usr-owner",
      "/api/mock/organizations/org-demo/members/usr-other",
      { method: "DELETE" },
    ),
    200,
  );
  assert.equal(removed.ok, true);

  const newOrganization = await readWorkspace(
    await workspaceRequest(
      "usr-editor",
      "/api/mock/organizations",
      { method: "POST", body: JSON.stringify({ name: "New Local Studio" }) },
    ),
    201,
  );
  const editorWorkspace = await readWorkspace(
    await workspaceRequest("usr-editor", "/api/mock/workspace"),
    200,
  );
  const createdOrganization = editorWorkspace.organizations.find(
    (entry) => entry.organization.id === newOrganization.organization.id,
  );
  assert.equal(createdOrganization.role, "owner");
  assert.equal(createdOrganization.members.length, 1);

  const unknownUser = await readWorkspace(
    await workspaceRequest("not-a-demo-user", "/api/mock/workspace"),
    401,
  );
  assert.equal(unknownUser.error.code, "UNAUTHENTICATED");
});


function makeSmokeZip(entryName = "Game.exe") {
  const name = Buffer.from(entryName, "utf8");
  const flags = 0x0800;
  const local = Buffer.alloc(30);
  local.writeUInt32LE(0x04034b50, 0);
  local.writeUInt16LE(20, 4);
  local.writeUInt16LE(flags, 6);
  local.writeUInt16LE(0, 8);
  local.writeUInt32LE(0, 14);
  local.writeUInt32LE(0, 18);
  local.writeUInt32LE(0, 22);
  local.writeUInt16LE(name.length, 26);
  local.writeUInt16LE(0, 28);

  const central = Buffer.alloc(46);
  central.writeUInt32LE(0x02014b50, 0);
  central.writeUInt16LE((3 << 8) | 20, 4);
  central.writeUInt16LE(20, 6);
  central.writeUInt16LE(flags, 8);
  central.writeUInt16LE(0, 10);
  central.writeUInt32LE(0, 16);
  central.writeUInt32LE(0, 20);
  central.writeUInt32LE(0, 24);
  central.writeUInt16LE(name.length, 28);
  central.writeUInt16LE(0, 30);
  central.writeUInt16LE(0, 32);
  central.writeUInt16LE(0, 34);
  central.writeUInt16LE(0, 36);
  central.writeUInt32LE((0o100644 << 16) >>> 0, 38);
  central.writeUInt32LE(0, 42);

  const directory = Buffer.concat([central, name]);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(0, 4);
  end.writeUInt16LE(0, 6);
  end.writeUInt16LE(1, 8);
  end.writeUInt16LE(1, 10);
  end.writeUInt32LE(directory.length, 12);
  end.writeUInt32LE(local.length + name.length, 16);
  end.writeUInt16LE(0, 20);

  return Buffer.concat([local, name, directory, end]);
}

function buildUploadForm({ token, zip = makeSmokeZip(), entryExecutable = "Game.exe" }) {
  const form = new FormData();
  form.append("file", new Blob([zip], { type: "application/zip" }), "SmokeGame.zip");
  form.set("entryExecutable", entryExecutable);
  form.set("engine", "Unity");
  form.set("targetOS", "windows-x64");
  form.set("resolution", "1920x1080");
  form.set("inputMode", "keyboard-mouse");
  form.set("clientUploadId", token);
  return form;
}

test("HTTP ZIP 빌드 업로드, 해시, 재시도 멱등성, 권한 및 목록 조회", async () => {
  const path = "/api/mock/organizations/org-demo/projects/project-demo/builds";
  const headers = { "x-gamevault-mock-user": "usr-owner" };
  const token = "http-smoke-build-upload-0001";
  const first = await readWorkspace(
    await request(path, {
      method: "POST",
      headers,
      body: buildUploadForm({ token }),
    }),
    201,
  );
  assert.equal(first.build.version, "v1");
  assert.equal(first.build.status, "validating");
  assert.equal(first.build.fileName, "SmokeGame.zip");
  assert.equal(first.build.entryExecutable, "Game.exe");
  assert.match(first.build.sha256, /^[a-f0-9]{64}$/);

  const replay = await readWorkspace(
    await request(path, {
      method: "POST",
      headers,
      body: buildUploadForm({ token }),
    }),
    201,
  );
  assert.equal(replay.build.id, first.build.id);

  const viewer = await readWorkspace(
    await request(path, {
      method: "POST",
      headers: { "x-gamevault-mock-user": "usr-viewer" },
      body: buildUploadForm({ token: "http-smoke-build-viewer-0001" }),
    }),
    403,
  );
  assert.equal(viewer.error.code, "FORBIDDEN");

  const invalid = await readWorkspace(
    await request(path, {
      method: "POST",
      headers,
      body: buildUploadForm({
        token: "http-smoke-build-invalid-0001",
        zip: Buffer.from("not a zip"),
      }),
    }),
    201,
  );
  assert.equal(invalid.build.status, "quarantined");
  assert.ok(invalid.build.validationIssues.length > 0);

  const listed = await readWorkspace(await request(path, { headers }), 200);
  assert.equal(listed.builds.length, 2);
  assert.ok(listed.builds.some((build) => build.id === first.build.id));

  const workspace = await readWorkspace(
    await workspaceRequest("usr-owner", "/api/mock/workspace"),
    200,
  );
  assert.equal(workspace.organizations[0].projects[0].builds.length, 2);
});

test("HTTP 빌드 심사, 캠페인 승인 및 모의 스트리밍 연결", async () => {
  const base = "/api/mock/organizations/org-demo/projects/project-demo";
  const headers = { "x-gamevault-mock-user": "usr-owner" };
  const buildUpload = await readWorkspace(
    await request(base + "/builds", {
      method: "POST",
      headers,
      body: buildUploadForm({ token: "http-smoke-campaign-build-0001" }),
    }),
    201,
  );
  assert.equal(buildUpload.build.status, "validating");

  const reviewed = await readWorkspace(
    await request(base + "/builds/" + buildUpload.build.id + "/review", {
      method: "POST",
      headers: { ...headers, "Content-Type": "application/json" },
      body: JSON.stringify({ decision: "approve", rightsConfirmed: true }),
    }),
    200,
  );
  assert.equal(reviewed.build.status, "approved");

  const created = await readWorkspace(
    await request(base + "/campaigns", {
      method: "POST",
      headers: { ...headers, "Content-Type": "application/json" },
      body: JSON.stringify({
        buildId: buildUpload.build.id,
        name: "HTTP Mock Campaign",
        description: "Campaign integration smoke test",
        maxParticipants: 3,
        maxConcurrentSessions: 1,
        sessionDurationMinutes: 5,
        ndaRequired: true,
      }),
    }),
    201,
  );
  assert.equal(created.campaign.status, "draft");
  assert.equal(created.campaign.buildVersion, "v3");
  assert.equal(created.campaign.mockOnly, true);

  const startPath = "/api/mock/campaigns/" + created.campaign.id + "/sessions";
  const beforeApproval = await request(startPath, {
    method: "POST",
    headers: { ...headers, "Content-Type": "application/json" },
    body: JSON.stringify({ clientToken: "campaign-http-session-token-000000000001" }),
  });
  assert.equal(beforeApproval.status, 409);

  const approved = await readWorkspace(
    await request("/api/mock/campaigns/" + created.campaign.id + "/approve", {
      method: "POST",
      headers,
    }),
    200,
  );
  assert.equal(approved.campaign.status, "approved");

  const firstToken = "campaign-http-session-token-000000000001";
  const started = await readWorkspace(
    await request(startPath, {
      method: "POST",
      headers: { ...headers, "Content-Type": "application/json" },
      body: JSON.stringify({ clientToken: firstToken }),
    }),
    201,
  );
  assert.equal(started.session.status, "ACTIVATING");

  const replayed = await readWorkspace(
    await request(startPath, {
      method: "POST",
      headers: { ...headers, "Content-Type": "application/json" },
      body: JSON.stringify({ clientToken: firstToken }),
    }),
    201,
  );
  assert.equal(replayed.replayed, true);
  assert.equal(replayed.session.streamSessionIdentifier, started.session.streamSessionIdentifier);

  const atCapacity = await request(startPath, {
    method: "POST",
    headers: { ...headers, "Content-Type": "application/json" },
    body: JSON.stringify({ clientToken: "campaign-http-session-token-000000000002" }),
  });
  assert.equal(atCapacity.status, 409);

  const viewerStart = await request(startPath, {
    method: "POST",
    headers: {
      "x-gamevault-mock-user": "usr-viewer",
      "Content-Type": "application/json",
    },
    body: JSON.stringify({ clientToken: "campaign-http-session-token-000000000003" }),
  });
  assert.equal(viewerStart.status, 403);

  await delay(1100);
  const sessionPath = startPath + "/" + started.session.streamSessionIdentifier;
  const active = await readWorkspace(await request(sessionPath, { headers }), 200);
  assert.equal(active.session.status, "ACTIVE");

  const terminating = await readWorkspace(
    await request(sessionPath, { method: "DELETE", headers }),
    200,
  );
  assert.equal(terminating.session.status, "TERMINATING");

  await delay(850);
  const terminated = await readWorkspace(await request(sessionPath, { headers }), 200);
  assert.equal(terminated.session.status, "TERMINATED");

  const second = await readWorkspace(
    await request(startPath, {
      method: "POST",
      headers: { ...headers, "Content-Type": "application/json" },
      body: JSON.stringify({ clientToken: "campaign-http-session-token-000000000004" }),
    }),
    201,
  );
  assert.equal(second.session.status, "ACTIVATING");

  const workspace = await readWorkspace(
    await workspaceRequest("usr-owner", "/api/mock/workspace"),
    200,
  );
  const project = workspace.organizations[0].projects.find((item) => item.id === "project-demo");
  assert.ok(project.campaigns.some((campaign) => campaign.id === created.campaign.id));
  assert.equal(project.campaigns.find((campaign) => campaign.id === created.campaign.id).status, "active");
});
