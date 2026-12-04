import assert from "node:assert/strict";
import test from "node:test";
import { MemoryWorkspaceProvider } from "../lib/workspace/provider.ts";

function createZip(name = "Game.exe"): Buffer {
  const filename = Buffer.from(name, "utf8");
  const flags = 0x0800;
  const local = Buffer.alloc(30);
  local.writeUInt32LE(0x04034b50, 0);
  local.writeUInt16LE(20, 4);
  local.writeUInt16LE(flags, 6);
  local.writeUInt16LE(0, 8);
  local.writeUInt32LE(0, 14);
  local.writeUInt32LE(0, 18);
  local.writeUInt32LE(0, 22);
  local.writeUInt16LE(filename.length, 26);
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
  central.writeUInt16LE(filename.length, 28);
  central.writeUInt16LE(0, 30);
  central.writeUInt16LE(0, 32);
  central.writeUInt16LE(0, 34);
  central.writeUInt16LE(0, 36);
  central.writeUInt32LE((0o100644 << 16) >>> 0, 38);
  central.writeUInt32LE(0, 42);

  const directory = Buffer.concat([central, filename]);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(0, 4);
  end.writeUInt16LE(0, 6);
  end.writeUInt16LE(1, 8);
  end.writeUInt16LE(1, 10);
  end.writeUInt32LE(directory.length, 12);
  end.writeUInt32LE(local.length + filename.length, 16);
  end.writeUInt16LE(0, 20);
  return Buffer.concat([local, filename, directory, end]);
}

function createProvider() {
  let sequence = 0;
  return new MemoryWorkspaceProvider({
    now: () => new Date("2026-12-04T00:00:00.000Z"),
    createId: () => String(++sequence).padStart(6, "0"),
  });
}

function upload(provider: MemoryWorkspaceProvider, zip = createZip(), token = "campaign-upload-token-0001") {
  return provider.uploadBuild("usr-owner", "org-demo", "project-demo", {
    fileName: "Game.zip",
    fileSizeBytes: zip.length,
    bytes: zip,
    entryExecutable: "Game.exe",
    engine: "Unity",
    targetOS: "windows-x64",
    resolution: "1920x1080",
    inputMode: "keyboard-mouse",
    clientUploadId: token,
  });
}

function approveBuild(provider: MemoryWorkspaceProvider, buildId: string) {
  return provider.reviewBuild("usr-owner", "org-demo", "project-demo", buildId, {
    decision: "approve",
    rightsConfirmed: true,
  });
}

function createCampaign(provider: MemoryWorkspaceProvider, buildId: string, overrides: Record<string, unknown> = {}) {
  return provider.createCampaign("usr-owner", "org-demo", "project-demo", buildId, {
    name: "December closed playtest",
    description: "Private local mock campaign",
    maxParticipants: 5,
    maxConcurrentSessions: 1,
    sessionDurationMinutes: 15,
    ndaRequired: true,
    ...overrides,
  });
}

test("빌드 권리 확인과 저장 파일 재검증 후에만 승인한다", () => {
  const provider = createProvider();
  const build = upload(provider);
  assert.equal(build.status, "validating");

  assert.throws(
    () => provider.reviewBuild("usr-owner", "org-demo", "project-demo", build.id, {
      decision: "approve",
      rightsConfirmed: false,
    }),
    { code: "INVALID_INPUT" },
  );
  assert.throws(
    () => provider.reviewBuild("usr-viewer", "org-demo", "project-demo", build.id, {
      decision: "approve",
      rightsConfirmed: true,
    }),
    { code: "FORBIDDEN" },
  );

  const approved = approveBuild(provider, build.id);
  assert.equal(approved.status, "approved");
  assert.equal(approved.reviewedBy, "usr-owner");
  assert.ok(approved.reviewedAt);
  assert.match(approved.reviewNote ?? "", /권리 확인/);
  assert.throws(() => approveBuild(provider, build.id), { code: "CONFLICT" });
});

test("격리된 빌드는 승인할 수 없고 소유자가 반려할 수 있다", () => {
  const provider = createProvider();
  const build = upload(provider, Buffer.from("not a zip"), "campaign-upload-invalid-0001");
  assert.equal(build.status, "quarantined");

  assert.throws(() => approveBuild(provider, build.id), { code: "CONFLICT" });
  const rejected = provider.reviewBuild("usr-owner", "org-demo", "project-demo", build.id, {
    decision: "reject",
    note: "ZIP 구조 검사 실패",
  });
  assert.equal(rejected.status, "rejected");
  assert.equal(rejected.reviewNote, "ZIP 구조 검사 실패");
});

test("승인된 빌드만 캠페인에 연결하고 인원·동시 세션·시간 한도를 검증한다", () => {
  const provider = createProvider();
  const build = upload(provider);
  assert.throws(() => createCampaign(provider, build.id), { code: "CONFLICT" });
  approveBuild(provider, build.id);

  const campaign = createCampaign(provider, build.id, {
    maxParticipants: 30,
    maxConcurrentSessions: 5,
    sessionDurationMinutes: 30,
  });
  assert.equal(campaign.status, "draft");
  assert.equal(campaign.buildVersion, "v1");
  assert.equal(campaign.maxParticipants, 30);
  assert.equal(campaign.maxConcurrentSessions, 5);
  assert.equal(campaign.sessionDurationMinutes, 30);
  assert.equal(campaign.mockOnly, true);

  for (const overrides of [
    { maxParticipants: 31 },
    { maxConcurrentSessions: 6 },
    { sessionDurationMinutes: 4 },
    { maxParticipants: 1, maxConcurrentSessions: 2 },
  ]) {
    assert.throws(() => createCampaign(provider, build.id, overrides), { code: "INVALID_INPUT" });
  }
  assert.throws(
    () => provider.createCampaign("usr-viewer", "org-demo", "project-demo", build.id, { name: "Viewer campaign" }),
    { code: "FORBIDDEN" },
  );
});

test("캠페인은 소유자 승인 전까지 스트리밍할 수 없다", () => {
  const provider = createProvider();
  const build = upload(provider);
  approveBuild(provider, build.id);
  const campaign = createCampaign(provider, build.id);

  assert.throws(() => provider.getCampaignForStream("usr-owner", campaign.id), { code: "CONFLICT" });
  assert.throws(() => provider.approveCampaign("usr-editor", campaign.id), { code: "FORBIDDEN" });

  const approved = provider.approveCampaign("usr-owner", campaign.id);
  assert.equal(approved.status, "approved");
  assert.equal(approved.approvedBy, "usr-owner");
  assert.ok(approved.approvedAt);
  assert.equal(provider.getCampaignForStream("usr-editor", campaign.id).id, campaign.id);
});

test("캠페인 세션은 중복 재시도와 동시 실행 한도를 관리한다", () => {
  const provider = createProvider();
  const build = upload(provider);
  approveBuild(provider, build.id);
  const campaign = createCampaign(provider, build.id);
  provider.approveCampaign("usr-owner", campaign.id);

  const firstToken = "campaign-session-token-000000000001";
  assert.deepEqual(provider.reserveCampaignSession("usr-owner", campaign.id, firstToken), {
    replayed: false,
    sessionId: null,
  });
  assert.deepEqual(provider.reserveCampaignSession("usr-owner", campaign.id, firstToken), {
    replayed: true,
    sessionId: null,
  });
  provider.recordCampaignSession("usr-owner", campaign.id, firstToken, "mock-000001", "ACTIVATING");
  assert.equal(provider.getCampaignForStream("usr-owner", campaign.id).status, "active");

  assert.throws(
    () => provider.reserveCampaignSession("usr-owner", campaign.id, "campaign-session-token-000000000002"),
    { code: "CONFLICT" },
  );

  provider.updateCampaignSessionStatus("usr-owner", campaign.id, "mock-000001", "TERMINATED");
  assert.deepEqual(provider.reserveCampaignSession("usr-owner", campaign.id, "campaign-session-token-000000000002"), {
    replayed: false,
    sessionId: null,
  });
});

test("다른 조직은 캠페인 세션을 조회하거나 시작할 수 없다", () => {
  const provider = createProvider();
  const build = upload(provider);
  approveBuild(provider, build.id);
  const campaign = createCampaign(provider, build.id);
  provider.approveCampaign("usr-owner", campaign.id);

  assert.throws(() => provider.getCampaignForStream("usr-other", campaign.id), { code: "NOT_FOUND" });
  assert.throws(
    () => provider.reserveCampaignSession("usr-other", campaign.id, "campaign-session-token-000000000003"),
    { code: "NOT_FOUND" },
  );
});

test("실행 중인 캠페인 세션이 있는 프로젝트는 삭제를 막고 종료 후 정리한다", () => {
  const provider = createProvider();
  const build = upload(provider);
  approveBuild(provider, build.id);
  const campaign = createCampaign(provider, build.id);
  provider.approveCampaign("usr-owner", campaign.id);

  const token = "campaign-session-delete-guard-0001";
  provider.reserveCampaignSession("usr-owner", campaign.id, token);
  provider.recordCampaignSession("usr-owner", campaign.id, token, "mock-delete-guard", "ACTIVE");

  assert.throws(
    () => provider.deleteProject("usr-owner", "org-demo", "project-demo"),
    { code: "CONFLICT" },
  );

  provider.updateCampaignSessionStatus("usr-owner", campaign.id, "mock-delete-guard", "TERMINATED");
  provider.deleteProject("usr-owner", "org-demo", "project-demo");
  assert.equal(provider.getWorkspace("usr-owner").organizations[0].projects.length, 0);
});
