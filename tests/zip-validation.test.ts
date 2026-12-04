import assert from "node:assert/strict";
import test from "node:test";
import { inspectZipArchive } from "../lib/workspace/zip-validation.ts";

interface ZipEntryOptions {
  name: string;
  flags?: number;
  method?: number;
  compressedSize?: number;
  uncompressedSize?: number;
  host?: number;
  unixMode?: number;
}

function createZip(entries: ZipEntryOptions[]): Buffer {
  const localParts: Buffer[] = [];
  const centralParts: Buffer[] = [];
  let localOffset = 0;

  for (const entry of entries) {
    const name = Buffer.from(entry.name, "utf8");
    const flags = entry.flags ?? 0x0800;
    const method = entry.method ?? 0;
    const compressedSize = entry.compressedSize ?? 0;
    const uncompressedSize = entry.uncompressedSize ?? 0;
    const data = compressedSize > 0 ? Buffer.alloc(compressedSize, 0x41) : Buffer.alloc(0);

    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(20, 4);
    local.writeUInt16LE(flags, 6);
    local.writeUInt16LE(method, 8);
    local.writeUInt32LE(0, 14);
    local.writeUInt32LE(compressedSize, 18);
    local.writeUInt32LE(uncompressedSize, 22);
    local.writeUInt16LE(name.length, 26);
    local.writeUInt16LE(0, 28);
    localParts.push(local, name, data);

    const central = Buffer.alloc(46);
    central.writeUInt32LE(0x02014b50, 0);
    central.writeUInt16LE(((entry.host ?? 3) << 8) | 20, 4);
    central.writeUInt16LE(20, 6);
    central.writeUInt16LE(flags, 8);
    central.writeUInt16LE(method, 10);
    central.writeUInt32LE(0, 16);
    central.writeUInt32LE(compressedSize, 20);
    central.writeUInt32LE(uncompressedSize, 24);
    central.writeUInt16LE(name.length, 28);
    central.writeUInt16LE(0, 30);
    central.writeUInt16LE(0, 32);
    central.writeUInt16LE(0, 34);
    central.writeUInt16LE(0, 36);
    central.writeUInt32LE((((entry.unixMode ?? 0o100644) << 16) >>> 0), 38);
    central.writeUInt32LE(localOffset, 42);
    centralParts.push(central, name);

    localOffset += local.length + name.length + data.length;
  }

  const centralDirectory = Buffer.concat(centralParts);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(0, 4);
  end.writeUInt16LE(0, 6);
  end.writeUInt16LE(entries.length, 8);
  end.writeUInt16LE(entries.length, 10);
  end.writeUInt32LE(centralDirectory.length, 12);
  end.writeUInt32LE(localOffset, 16);
  end.writeUInt16LE(0, 20);

  return Buffer.concat([...localParts, centralDirectory, end]);
}

test("정상 ZIP의 파일 목록과 압축 해제 예정 용량을 읽는다", () => {
  const zip = createZip([
    { name: "Game.exe" },
    { name: "Data/level01.pak" },
    { name: "Data/" , unixMode: 0o040755 },
  ]);
  const result = inspectZipArchive(zip);

  assert.deepEqual(result.issues, []);
  assert.deepEqual(result.entries, ["Game.exe", "Data/level01.pak"]);
  assert.equal(result.totalUncompressedBytes, 0);
});

test("상위 경로 이동, 절대 경로, Windows 예약 이름을 거부한다", () => {
  for (const name of ["../Game.exe", "/Game.exe", "C:/Game.exe", "CON.txt", "folder/../Game.exe"]) {
    const result = inspectZipArchive(createZip([{ name }]));
    assert.ok(result.issues.length > 0, name);
    assert.deepEqual(result.entries, [], name);
  }
});

test("중복 경로, 암호화 항목, 심볼릭 링크를 거부한다", () => {
  const duplicate = inspectZipArchive(createZip([
    { name: "Game.exe" },
    { name: "game.exe" },
  ]));
  assert.ok(duplicate.issues.some((issue) => issue.includes("중복")));

  const encrypted = inspectZipArchive(createZip([{ name: "Game.exe", flags: 0x0801 }]));
  assert.ok(encrypted.issues.some((issue) => issue.includes("암호화")));

  const symlink = inspectZipArchive(createZip([{ name: "Game.exe", unixMode: 0o120777 }]));
  assert.ok(symlink.issues.some((issue) => issue.includes("심볼릭 링크")));
});

test("비정상 압축률과 손상된 ZIP을 거부한다", () => {
  const bombLike = inspectZipArchive(createZip([
    { name: "Game.exe", compressedSize: 1, uncompressedSize: 100_000 },
  ]));
  assert.ok(bombLike.issues.some((issue) => issue.includes("압축률")));

  const invalid = inspectZipArchive(Buffer.from("not a zip"));
  assert.ok(invalid.issues.length > 0);
  assert.deepEqual(invalid.entries, []);
});

test("ZIP 파일 이름의 UTF-8 플래그가 없는 비ASCII 경로를 거부한다", () => {
  const zip = createZip([{ name: "게임.exe", flags: 0 }]);
  const result = inspectZipArchive(zip);
  assert.ok(result.issues.some((issue) => issue.includes("UTF-8")));
});
