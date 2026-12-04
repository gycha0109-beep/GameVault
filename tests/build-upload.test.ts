import assert from "node:assert/strict";
import { createHash } from "node:crypto";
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

  const centralDirectory = Buffer.concat([central, filename]);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(0, 4);
  end.writeUInt16LE(0, 6);
  end.writeUInt16LE(1, 8);
  end.writeUInt16LE(1, 10);
  end.writeUInt32LE(centralDirectory.length, 12);
  end.writeUInt32LE(local.length + filename.length, 16);
  end.writeUInt16LE(0, 20);

  return Buffer.concat([local, filename, centralDirectory, end]);
}

function createProvider() {
  let sequence = 0;
  return new MemoryWorkspaceProvider({
    now: () => new Date("2026-12-04T00:00:00.000Z"),
    createId: () => String(++sequence).padStart(6, "0"),
  });
}

function upload(provider: MemoryWorkspaceProvider, options: {
  userId?: string;
  zip?: Buffer;
  token?: string;
  entryExecutable?: string;
} = {}) {
  const zip = options.zip ?? createZip();
  return provider.uploadBuild(options.userId ?? "usr-owner", "org-demo", "project-demo", {
    fileName: "Game.zip",
    fileSizeBytes: zip.length,
    bytes: zip,
    entryExecutable: options.entryExecutable ?? "Game.exe",
    engine: "Unity",
    targetOS: "windows-x64",
    resolution: "1920x1080",
    inputMode: "keyboard-mouse",
    clientUploadId: options.token ?? "retry-token-0000001",
  });
}

test("정상 빌드는 SHA-256, 실행 파일, 환경 정보를 기록하고 심사 전 검증 상태로 둔다", () => {
  const provider = createProvider();
  const zip = createZip();
  const build = upload(provider, { zip });

  assert.equal(build.version, "v1");
  assert.equal(build.status, "validating");
  assert.equal(build.sha256, createHash("sha256").update(zip).digest("hex"));
  assert.equal(build.entryExecutable, "Game.exe");
  assert.equal(build.engine, "Unity");
  assert.equal(build.targetOS, "windows-x64");
  assert.equal(build.resolution, "1920x1080");
  assert.equal(build.inputMode, "keyboard-mouse");
  assert.equal(build.archiveEntryCount, 1);
  assert.deepEqual(build.validationIssues, []);

  const ownerWorkspace = provider.getWorkspace("usr-owner");
  assert.equal(ownerWorkspace.organizations[0].projects[0].builds[0].id, build.id);
  assert.equal(provider.listBuilds("usr-viewer", "org-demo", "project-demo")[0].id, build.id);
});

test("업로드 재시도는 같은 빌드로 수렴하고 다른 파일의 토큰 재사용은 거부한다", () => {
  const provider = createProvider();
  const first = upload(provider);
  const replay = upload(provider);

  assert.equal(replay.id, first.id);
  assert.equal(provider.listBuilds("usr-owner", "org-demo", "project-demo").length, 1);

  assert.throws(
    () => upload(provider, { zip: createZip("Other.exe") }),
    { code: "CONFLICT" },
  );
});

test("빌드 버전은 증가하고 파일 내용과 진입 파일이 다르면 격리한다", () => {
  const provider = createProvider();
  const first = upload(provider);
  const second = upload(provider, {
    zip: createZip("Other.exe"),
    token: "retry-token-0000002",
  });
  assert.equal(first.version, "v1");
  assert.equal(second.version, "v2");
  assert.equal(second.status, "quarantined");
  assert.ok(second.validationIssues.some((issue) => issue.includes("ZIP 내부에 없습니다")));
});

test("손상된 ZIP과 경로 이동을 포함한 빌드는 격리 상태를 유지한다", () => {
  const provider = createProvider();
  const invalid = Buffer.from("not a zip");
  const damaged = upload(provider, { zip: invalid });
  assert.equal(damaged.status, "quarantined");
  assert.equal(damaged.sha256, createHash("sha256").update(invalid).digest("hex"));
  assert.ok(damaged.validationIssues.some((issue) => issue.includes("ZIP")));

  const traversal = upload(provider, {
    zip: createZip("../Game.exe"),
    token: "retry-token-0000003",
    entryExecutable: "../Game.exe",
  });
  assert.equal(traversal.status, "quarantined");
  assert.ok(traversal.validationIssues.some((issue) => issue.includes("경로")));
});

test("조회자는 업로드할 수 없고 다른 조직의 프로젝트 ID도 사용할 수 없다", () => {
  const provider = createProvider();
  assert.throws(() => upload(provider, { userId: "usr-viewer" }), { code: "FORBIDDEN" });
  assert.throws(
    () => provider.uploadBuild("usr-owner", "org-demo", "project-other", {
      fileName: "Game.zip",
      fileSizeBytes: 1,
      bytes: new Uint8Array([1]),
      entryExecutable: "Game.exe",
      engine: "Unity",
      targetOS: "windows-x64",
      resolution: "1920x1080",
      inputMode: "keyboard-mouse",
      clientUploadId: "retry-token-0000004",
    }),
    { code: "NOT_FOUND" },
  );
});

test("해상도, 입력 방식, OS 및 업로드 재시도 식별자를 검증한다", () => {
  const provider = createProvider();
  const zip = createZip();
  const base = {
    fileName: "Game.zip",
    fileSizeBytes: zip.length,
    bytes: zip,
    entryExecutable: "Game.exe",
    engine: "Unity",
    targetOS: "windows-x64",
    resolution: "1920x1080",
    inputMode: "keyboard-mouse",
    clientUploadId: "retry-token-0000005",
  };

  assert.throws(
    () => provider.uploadBuild("usr-owner", "org-demo", "project-demo", { ...base, targetOS: "macos" }),
    { code: "INVALID_INPUT" },
  );
  assert.throws(
    () => provider.uploadBuild("usr-owner", "org-demo", "project-demo", { ...base, resolution: "1024x768" }),
    { code: "INVALID_INPUT" },
  );
  assert.throws(
    () => provider.uploadBuild("usr-owner", "org-demo", "project-demo", { ...base, inputMode: "touch" }),
    { code: "INVALID_INPUT" },
  );
  assert.throws(
    () => provider.uploadBuild("usr-owner", "org-demo", "project-demo", { ...base, clientUploadId: "short" }),
    { code: "INVALID_INPUT" },
  );
});
