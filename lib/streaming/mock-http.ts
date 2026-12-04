import { MemoryStreamSessionProvider } from "./mock-provider.ts";
import {
  StreamingError,
  type StartStreamRequest,
  type StreamSessionProvider,
  type StreamSessionReference,
  type StreamingErrorCode,
} from "./provider.ts";

// Next can load each route in a separate bundle. Share one store within the Node process.
const local = globalThis as typeof globalThis & {
  gameVaultMockSessions?: StreamSessionProvider;
};
export const provider = (local.gameVaultMockSessions ??= new MemoryStreamSessionProvider());

export function mockApiEnabled(): boolean {
  return process.env.NODE_ENV !== "production" || process.env.GAMEVAULT_ENABLE_MOCK_API === "1";
}

const mockHeaders = { "Cache-Control": "no-store", "X-GameVault-Mode": "MOCK" };

const identifierPatterns = {
  streamgroup: /^arn:aws:gameliftstreams:[a-zA-Z0-9-]+:[0-9]{12}:streamgroup\/[a-zA-Z0-9-]+$/,
  application: /^arn:aws:gameliftstreams:[a-zA-Z0-9-]+:[0-9]{12}:application\/[a-zA-Z0-9-]+$/,
  streamsession: /^arn:aws:gameliftstreams:[a-zA-Z0-9-]+:[0-9]{12}:streamsession\/[a-zA-Z0-9-]+\/[a-zA-Z0-9-]+$/,
};

function parseIdentifier(value: unknown, kind: keyof typeof identifierPatterns): string {
  if (
    typeof value !== "string" ||
    value.length > 128 ||
    (!/^[a-zA-Z0-9-]+$/.test(value) && !identifierPatterns[kind].test(value))
  ) {
    throw new StreamingError("INVALID_INPUT", `${kind} 식별자는 올바른 ID 또는 ARN이어야 합니다.`);
  }

  return value;
}

export function parseStartRequest(group: string, body: unknown): StartStreamRequest {
  if (!body || typeof body !== "object" || Array.isArray(body)) {
    throw new StreamingError("INVALID_INPUT", "시작 요청은 JSON 객체여야 합니다.");
  }

  const { applicationIdentifier, protocol, signalRequest, clientToken, ...extra } =
    body as Record<string, unknown>;

  if (Object.keys(extra).length > 0) {
    throw new StreamingError("INVALID_INPUT", "MOCK 시작 요청에 지원하지 않는 필드가 있습니다.");
  }

  if (protocol !== "WebRTC" || signalRequest !== "NO_CLIENT_CONNECTION") {
    throw new StreamingError("INVALID_INPUT", "MOCK은 WebRTC와 NO_CLIENT_CONNECTION만 받습니다.");
  }

  if (typeof clientToken !== "string" || !/^[\x21-\x7E]{32,128}$/.test(clientToken)) {
    throw new StreamingError("INVALID_INPUT", "ClientToken은 공백 없는 ASCII 32~128자여야 합니다.");
  }

  return {
    streamGroupIdentifier: parseIdentifier(group, "streamgroup"),
    applicationIdentifier: parseIdentifier(applicationIdentifier, "application"),
    protocol,
    signalRequest,
    clientToken,
  };
}

export function parseSessionReference(group: string, session: string): StreamSessionReference {
  return {
    streamGroupIdentifier: parseIdentifier(group, "streamgroup"),
    streamSessionIdentifier: parseIdentifier(session, "streamsession"),
  };
}

export function mockJson(body: object, status = 200): Response {
  return Response.json({ mode: "MOCK", ...body }, { status, headers: mockHeaders });
}

export function mockNoContent(): Response {
  return new Response(null, { status: 204, headers: mockHeaders });
}

const statusByError: Record<StreamingErrorCode, number> = {
  INVALID_INPUT: 400,
  TOKEN_CONFLICT: 409,
  SESSION_NOT_FOUND: 404,
  SESSION_ACTIVATING: 409,
};

export function mockError(error: unknown): Response {
  if (error instanceof StreamingError) {
    return mockJson({ error: { code: error.code, message: error.message } }, statusByError[error.code]);
  }

  throw error;
}
