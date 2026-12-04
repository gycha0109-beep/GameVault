import assert from "node:assert/strict";
import test from "node:test";
import { MemoryWorkspaceProvider } from "../lib/workspace/provider.ts";

function createProvider() {
  let sequence = 0;
  return new MemoryWorkspaceProvider({
    now: () => new Date("2026-12-04T00:00:00.000Z"),
    createId: () => String(++sequence).padStart(6, "0"),
  });
}

test("사용자는 자신이 속한 조직과 프로젝트만 조회한다", () => {
  const provider = createProvider();
  const owner = provider.getWorkspace("usr-owner");
  const other = provider.getWorkspace("usr-other");
  const viewer = provider.getWorkspace("usr-viewer");

  assert.deepEqual(owner.organizations.map((entry) => entry.organization.id), ["org-demo"]);
  assert.deepEqual(other.organizations.map((entry) => entry.organization.id), ["org-other"]);
  assert.equal(owner.organizations[0].projects[0].id, "project-demo");
  assert.equal(other.organizations[0].projects[0].id, "project-other");
  assert.equal(viewer.organizations[0].availableUsers.length, 0);
  assert.throws(() => provider.getWorkspace("unknown-user"), { code: "UNAUTHENTICATED" });
});

test("다른 조직의 프로젝트는 직접 ID를 알아도 조회하거나 변경할 수 없다", () => {
  const provider = createProvider();
  assert.throws(() => provider.listProjects("usr-other", "org-demo"), { code: "NOT_FOUND" });
  assert.throws(
    () => provider.updateProject("usr-owner", "org-demo", "project-other", { name: "Hijacked" }),
    { code: "NOT_FOUND" },
  );
  assert.throws(
    () => provider.deleteProject("usr-owner", "org-demo", "project-other"),
    { code: "NOT_FOUND" },
  );
});

test("owner와 editor는 프로젝트를 만들고 수정하지만 삭제는 owner만 가능하다", () => {
  const provider = createProvider();
  const created = provider.createProject("usr-editor", "org-demo", {
    name: "New Game",
    description: "Prototype",
  });
  assert.equal(created.name, "New Game");
  assert.match(created.slug, /^new-game-/);

  const updated = provider.updateProject("usr-editor", "org-demo", created.id, {
    name: "New Game Revised",
    description: "Updated",
  });
  assert.equal(updated.name, "New Game Revised");
  assert.equal(updated.description, "Updated");

  assert.throws(
    () => provider.deleteProject("usr-editor", "org-demo", created.id),
    { code: "FORBIDDEN" },
  );
  assert.throws(
    () => provider.createProject("usr-viewer", "org-demo", { name: "Blocked" }),
    { code: "FORBIDDEN" },
  );
  assert.throws(
    () => provider.updateProject("usr-viewer", "org-demo", "project-demo", { name: "Blocked" }),
    { code: "FORBIDDEN" },
  );

  provider.deleteProject("usr-owner", "org-demo", created.id);
  assert.equal(provider.listProjects("usr-owner", "org-demo").some((project) => project.id === created.id), false);
});

test("조직 소유자만 팀원을 추가·변경·제거할 수 있고 소유자는 보호된다", () => {
  const provider = createProvider();
  const added = provider.addMember("usr-owner", "org-demo", "usr-other", "viewer");
  assert.equal(added.role, "viewer");
  assert.throws(
    () => provider.addMember("usr-owner", "org-demo", "usr-other", "editor"),
    { code: "CONFLICT" },
  );
  assert.throws(
    () => provider.addMember("usr-editor", "org-demo", "usr-other", "editor"),
    { code: "FORBIDDEN" },
  );

  assert.equal(provider.updateMemberRole("usr-owner", "org-demo", "usr-other", "editor").role, "editor");
  assert.throws(
    () => provider.updateMemberRole("usr-owner", "org-demo", "usr-owner", "viewer"),
    { code: "CONFLICT" },
  );
  assert.throws(
    () => provider.removeMember("usr-owner", "org-demo", "usr-owner"),
    { code: "CONFLICT" },
  );

  provider.removeMember("usr-owner", "org-demo", "usr-other");
  assert.equal(
    provider.getWorkspace("usr-other").organizations.some((entry) => entry.organization.id === "org-demo"),
    false,
  );
});

test("새 조직은 생성자를 owner로 등록하고 다른 조직과 분리한다", () => {
  const provider = createProvider();
  const organization = provider.createOrganization("usr-editor", "My Studio");
  const workspace = provider.getWorkspace("usr-editor");
  const created = workspace.organizations.find((entry) => entry.organization.id === organization.id);

  assert.equal(created?.organization.name, "My Studio");
  assert.equal(created?.role, "owner");
  assert.equal(created?.members.length, 1);
  assert.equal(created?.members[0].user.id, "usr-editor");
  assert.deepEqual(created?.projects, []);
});

test("입력 길이와 역할을 검증한다", () => {
  const provider = createProvider();
  assert.throws(() => provider.createOrganization("usr-owner", " "), { code: "INVALID_INPUT" });
  assert.throws(
    () => provider.createProject("usr-owner", "org-demo", { name: "x" }),
    { code: "INVALID_INPUT" },
  );
  assert.throws(
    () => provider.addMember("usr-owner", "org-demo", "usr-other", "owner"),
    { code: "INVALID_INPUT" },
  );
});
