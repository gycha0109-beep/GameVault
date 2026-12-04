import { Buffer } from "node:buffer";
import { TextDecoder } from "node:util";

export const MAX_BUILD_BYTES = 50 * 1024 * 1024;
export const MAX_TOTAL_BUILD_BYTES = 250 * 1024 * 1024;
const MAX_ENTRIES = 10_000;
const MAX_ENTRY_BYTES = 256 * 1024 * 1024;
const MAX_TOTAL_UNCOMPRESSED_BYTES = 1024 * 1024 * 1024;
const MAX_COMPRESSION_RATIO = 200;
const ALLOWED_GENERAL_FLAGS = 0x080e;

export interface ZipInspection {
  entries: string[];
  issues: string[];
  totalUncompressedBytes: number;
}

interface LocalRange {
  start: number;
  end: number;
}

function decodeName(raw: Buffer, flags: number): string | null {
  try {
    if ((flags & 0x0800) !== 0) {
      return new TextDecoder("utf-8", { fatal: true }).decode(raw);
    }
    if (raw.some((byte) => byte > 0x7f)) return null;
    return raw.toString("ascii");
  } catch {
    return null;
  }
}

function normalizeAndValidatePath(rawName: string): { name: string; isDirectory: boolean; valid: boolean } {
  const name = rawName.replace(/\\/g, "/").normalize("NFC");
  const isDirectory = name.endsWith("/");
  const segments = name.split("/");
  const reserved = /^(con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\.|$)/i;
  const invalid =
    !name ||
    name.startsWith("/") ||
    /^[a-zA-Z]:/.test(name) ||
    name.includes("\0") ||
    name.includes(":") ||
    /[<>:"|?*]/.test(name) ||
    segments.some((segment, index) => {
      if (index === segments.length - 1 && isDirectory && segment === "") return false;
      if (!segment || segment === "." || segment === "..") return true;
      if (/[. ]$/.test(segment)) return true;
      return reserved.test(segment);
    });
  return { name, isDirectory, valid: !invalid };
}

export function inspectZipArchive(input: Uint8Array): ZipInspection {
  const data = Buffer.from(input.buffer, input.byteOffset, input.byteLength);
  const issues: string[] = [];
  const entries: string[] = [];
  const localRanges: LocalRange[] = [];

  if (data.length < 22) {
    return { entries, issues: ["ZIP 파일이 너무 짧거나 비어 있습니다."], totalUncompressedBytes: 0 };
  }

  const minimumOffset = Math.max(0, data.length - 22 - 0xffff);
  let endRecord = -1;
  for (let offset = data.length - 22; offset >= minimumOffset; offset -= 1) {
    if (data.readUInt32LE(offset) !== 0x06054b50) continue;
    const commentLength = data.readUInt16LE(offset + 20);
    if (offset + 22 + commentLength === data.length) {
      endRecord = offset;
      break;
    }
  }

  if (endRecord < 0) {
    return { entries, issues: ["ZIP 종료 레코드를 찾을 수 없습니다."], totalUncompressedBytes: 0 };
  }

  const diskNumber = data.readUInt16LE(endRecord + 4);
  const centralDisk = data.readUInt16LE(endRecord + 6);
  const entriesOnDisk = data.readUInt16LE(endRecord + 8);
  const entryCount = data.readUInt16LE(endRecord + 10);
  const centralSize = data.readUInt32LE(endRecord + 12);
  const centralOffset = data.readUInt32LE(endRecord + 16);

  if (diskNumber !== 0 || centralDisk !== 0 || entriesOnDisk !== entryCount) {
    issues.push("분할 ZIP 파일은 지원하지 않습니다.");
  }
  if (entryCount === 0xffff || centralSize === 0xffffffff || centralOffset === 0xffffffff) {
    issues.push("ZIP64 형식은 현재 등록 단계에서 지원하지 않습니다.");
  }
  if (entryCount > MAX_ENTRIES) issues.push("ZIP 내부 파일 수가 10,000개 제한을 초과했습니다.");
  if (centralOffset + centralSize !== endRecord || centralOffset > data.length) {
    issues.push("ZIP 중앙 디렉터리 위치가 올바르지 않습니다.");
  }
  if (entryCount > 0 && (centralOffset === 0 || data.readUInt32LE(0) !== 0x04034b50)) {
    issues.push("자체 실행 압축 파일 또는 ZIP 앞부분에 추가 데이터가 있는 형식은 지원하지 않습니다.");
  }
  if (issues.length > 0) return { entries, issues, totalUncompressedBytes: 0 };

  let cursor = centralOffset;
  const centralEnd = centralOffset + centralSize;
  const seenPaths = new Set<string>();
  const seenLocalOffsets = new Set<number>();
  let totalUncompressedBytes = 0;

  for (let index = 0; index < entryCount; index += 1) {
    if (cursor + 46 > centralEnd || data.readUInt32LE(cursor) !== 0x02014b50) {
      issues.push("ZIP 중앙 디렉터리 항목이 손상되었습니다.");
      break;
    }

    const madeByHost = data.readUInt8(cursor + 5);
    const flags = data.readUInt16LE(cursor + 8);
    const method = data.readUInt16LE(cursor + 10);
    const crc32 = data.readUInt32LE(cursor + 16);
    const compressedSize = data.readUInt32LE(cursor + 20);
    const uncompressedSize = data.readUInt32LE(cursor + 24);
    const nameLength = data.readUInt16LE(cursor + 28);
    const extraLength = data.readUInt16LE(cursor + 30);
    const commentLength = data.readUInt16LE(cursor + 32);
    const externalAttributes = data.readUInt32LE(cursor + 38);
    const localOffset = data.readUInt32LE(cursor + 42);
    const nextEntry = cursor + 46 + nameLength + extraLength + commentLength;

    if (nextEntry > centralEnd) {
      issues.push("ZIP 파일 이름 또는 중앙 디렉터리 길이가 올바르지 않습니다.");
      break;
    }

    const rawNameBytes = data.subarray(cursor + 46, cursor + 46 + nameLength);
    const rawName = decodeName(rawNameBytes, flags);
    if (rawName === null) {
      issues.push("ZIP 파일 이름이 올바른 UTF-8 또는 ASCII 형식이 아닙니다.");
      cursor = nextEntry;
      continue;
    }

    const normalized = normalizeAndValidatePath(rawName);
    const pathKey = normalized.name.toLocaleLowerCase("en-US");
    if (!normalized.valid) issues.push("ZIP에 절대 경로, 상위 경로 이동 또는 운영체제에서 허용하지 않는 파일 경로가 있습니다.");
    if (seenPaths.has(pathKey)) issues.push("ZIP 내부에 중복 파일 경로가 있습니다.");
    seenPaths.add(pathKey);

    const unixMode = externalAttributes >>> 16;
    const fileType = unixMode & 0o170000;
    if ((madeByHost === 3 || madeByHost === 19) && fileType !== 0 && fileType !== 0o100000 && fileType !== 0o040000) {
      issues.push("ZIP 심볼릭 링크 또는 특수 파일은 허용하지 않습니다.");
    }
    if ((flags & ~ALLOWED_GENERAL_FLAGS) !== 0) {
      issues.push("암호화되었거나 지원하지 않는 ZIP 옵션이 포함되어 있습니다.");
    }
    if (method !== 0 && method !== 8) issues.push("지원하지 않는 ZIP 압축 방식이 포함되어 있습니다.");
    if (method === 0 && (flags & 0x0006) !== 0) issues.push("압축되지 않은 ZIP 항목에 잘못된 압축 옵션이 있습니다.");
    if (uncompressedSize > MAX_ENTRY_BYTES) issues.push("압축 해제 후 256 MiB를 초과하는 파일이 포함되어 있습니다.");
    if (normalized.isDirectory && (compressedSize !== 0 || uncompressedSize !== 0)) {
      issues.push("ZIP 디렉터리 항목에 파일 데이터가 포함되어 있습니다.");
    }

    totalUncompressedBytes += uncompressedSize;
    if (totalUncompressedBytes > MAX_TOTAL_UNCOMPRESSED_BYTES) {
      issues.push("압축 해제 후 전체 용량이 1 GiB 제한을 초과합니다.");
    }
    if (uncompressedSize > 0 && (compressedSize === 0 || uncompressedSize / compressedSize > MAX_COMPRESSION_RATIO)) {
      issues.push("비정상적으로 높은 압축률의 파일이 포함되어 있습니다.");
    }

    if (seenLocalOffsets.has(localOffset)) issues.push("ZIP 항목이 동일한 로컬 파일 데이터를 공유합니다.");
    seenLocalOffsets.add(localOffset);

    if (localOffset + 30 > centralOffset || localOffset + 30 > data.length || data.readUInt32LE(localOffset) !== 0x04034b50) {
      issues.push("ZIP 로컬 파일 헤더가 손상되었습니다.");
    } else {
      const localFlags = data.readUInt16LE(localOffset + 6);
      const localMethod = data.readUInt16LE(localOffset + 8);
      const localCrc32 = data.readUInt32LE(localOffset + 14);
      const localCompressedSize = data.readUInt32LE(localOffset + 18);
      const localUncompressedSize = data.readUInt32LE(localOffset + 22);
      const localNameLength = data.readUInt16LE(localOffset + 26);
      const localExtraLength = data.readUInt16LE(localOffset + 28);
      const localNameStart = localOffset + 30;
      const localDataStart = localNameStart + localNameLength + localExtraLength;
      const localNameEnd = localNameStart + localNameLength;
      const localName = data.subarray(localNameStart, localNameEnd);
      const hasDataDescriptor = (flags & 0x0008) !== 0;
      const localSizesMatch = hasDataDescriptor
        ? (localCompressedSize === 0 || localCompressedSize === compressedSize) &&
          (localUncompressedSize === 0 || localUncompressedSize === uncompressedSize) &&
          (localCrc32 === 0 || localCrc32 === crc32)
        : localCompressedSize === compressedSize &&
          localUncompressedSize === uncompressedSize &&
          localCrc32 === crc32;

      if (
        localDataStart > centralOffset ||
        localFlags !== flags ||
        localMethod !== method ||
        !localName.equals(rawNameBytes) ||
        !localSizesMatch ||
        localDataStart + compressedSize > centralOffset
      ) {
        issues.push("ZIP 로컬 헤더와 중앙 디렉터리 정보가 일치하지 않습니다.");
      } else {
        let localEnd = localDataStart + compressedSize;
        if (hasDataDescriptor) {
          if (localEnd + 12 > centralOffset) {
            issues.push("ZIP 데이터 설명자 영역이 손상되었습니다.");
          } else {
            const descriptorHasSignature = data.readUInt32LE(localEnd) === 0x08074b50;
            const descriptorStart = localEnd + (descriptorHasSignature ? 4 : 0);
            const descriptorLength = descriptorHasSignature ? 16 : 12;
            if (
              localEnd + descriptorLength > centralOffset ||
              data.readUInt32LE(descriptorStart) !== crc32 ||
              data.readUInt32LE(descriptorStart + 4) !== compressedSize ||
              data.readUInt32LE(descriptorStart + 8) !== uncompressedSize
            ) {
              issues.push("ZIP 데이터 설명자 값이 중앙 디렉터리와 일치하지 않습니다.");
            }
            localEnd += descriptorLength;
          }
        }
        localRanges.push({ start: localOffset, end: localEnd });
      }
    }

    if (!normalized.isDirectory && normalized.valid) entries.push(normalized.name);
    cursor = nextEntry;
  }

  if (cursor !== centralEnd) issues.push("ZIP 중앙 디렉터리 길이와 항목 정보가 일치하지 않습니다.");

  localRanges.sort((a, b) => a.start - b.start);
  for (let index = 1; index < localRanges.length; index += 1) {
    if (localRanges[index].start < localRanges[index - 1].end) {
      issues.push("ZIP 로컬 파일 데이터 영역이 서로 겹칩니다.");
      break;
    }
  }

  return {
    entries,
    issues: [...new Set(issues)],
    totalUncompressedBytes,
  };
}
