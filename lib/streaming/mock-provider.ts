import {
  StreamingError,
  type StartStreamRequest,
  type StartStreamResult,
  type StreamSession,
  type StreamSessionProvider,
  type StreamSessionReference,
} from "./provider.ts";

interface SessionRecord {
  request: StartStreamRequest;
  id: string;
  activeAt: number;
  terminateAt?: number;
}

const activationDelayMs = 1000;
const terminationDelayMs = 800;

export class MemoryStreamSessionProvider implements StreamSessionProvider {
  private readonly sessions = new Map<string, SessionRecord>();
  private readonly requests = new Map<string, SessionRecord>();
  private readonly now: () => number;

  constructor(now: () => number = () => performance.now()) {
    this.now = now;
  }

  async start(request: StartStreamRequest): Promise<StartStreamResult> {
    const existing = this.requests.get(request.clientToken);
    if (existing) {
      const original = existing.request;
      if (
        original.streamGroupIdentifier !== request.streamGroupIdentifier ||
        original.applicationIdentifier !== request.applicationIdentifier ||
        original.protocol !== request.protocol ||
        original.signalRequest !== request.signalRequest
      ) {
        throw new StreamingError(
          "TOKEN_CONFLICT",
          "이 ClientToken은 다른 시작 요청에 이미 사용되었습니다.",
        );
      }

      return { session: this.snapshot(existing), replayed: true };
    }

    const now = this.now();
    const record: SessionRecord = {
      request: { ...request },
      id: `mock-${String(this.sessions.size + 1).padStart(6, "0")}`,
      activeAt: now + activationDelayMs,
    };
    this.sessions.set(record.id, record);
    this.requests.set(request.clientToken, record);
    return { session: this.snapshot(record, now), replayed: false };
  }

  async get(reference: StreamSessionReference): Promise<StreamSession> {
    return this.snapshot(this.find(reference));
  }

  async terminate(reference: StreamSessionReference): Promise<void> {
    const record = this.find(reference);
    if (record.terminateAt !== undefined) return;

    const now = this.now();
    if (now < record.activeAt) {
      throw new StreamingError(
        "SESSION_ACTIVATING",
        "세션이 준비 중입니다. ACTIVE 상태에서 종료를 다시 요청하세요.",
      );
    }

    record.terminateAt = now + terminationDelayMs;
  }

  private find(reference: StreamSessionReference): SessionRecord {
    const record = this.sessions.get(reference.streamSessionIdentifier);
    if (!record || record.request.streamGroupIdentifier !== reference.streamGroupIdentifier) {
      throw new StreamingError("SESSION_NOT_FOUND", "해당 스트림 그룹에 세션이 없습니다.");
    }

    return record;
  }

  private snapshot(record: SessionRecord, now = this.now()): StreamSession {
    const { streamGroupIdentifier, applicationIdentifier, protocol } = record.request;
    const session: StreamSession = {
      streamGroupIdentifier,
      applicationIdentifier,
      protocol,
      streamSessionIdentifier: record.id,
      status: "ACTIVATING",
    };

    if (record.terminateAt !== undefined) {
      if (now >= record.terminateAt) {
        return { ...session, status: "TERMINATED", statusReason: "apiTerminated" };
      }

      return { ...session, status: "TERMINATING" };
    }

    if (now >= record.activeAt) return { ...session, status: "ACTIVE" };
    return session;
  }
}
