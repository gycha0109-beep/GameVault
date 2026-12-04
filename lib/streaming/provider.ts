export type StreamProtocol = "WebRTC";

export type StreamSessionStatus =
  | "ACTIVATING"
  | "ACTIVE"
  | "CONNECTED"
  | "PENDING_CLIENT_RECONNECTION"
  | "RECONNECTING"
  | "TERMINATING"
  | "TERMINATED"
  | "ERROR";

export interface StartStreamRequest {
  streamGroupIdentifier: string;
  applicationIdentifier: string;
  protocol: StreamProtocol;
  signalRequest: string;
  clientToken: string;
}

export interface StreamSessionReference {
  streamGroupIdentifier: string;
  streamSessionIdentifier: string;
}

export interface StreamSession extends StreamSessionReference {
  applicationIdentifier: string;
  protocol: StreamProtocol;
  status: StreamSessionStatus;
  statusReason?: string;
}

export interface StartStreamResult {
  session: StreamSession;
  replayed: boolean;
}

export interface StreamSessionProvider {
  start(request: StartStreamRequest): Promise<StartStreamResult>;
  get(reference: StreamSessionReference): Promise<StreamSession>;
  terminate(reference: StreamSessionReference): Promise<void>;
}

export type StreamingErrorCode =
  | "INVALID_INPUT"
  | "TOKEN_CONFLICT"
  | "SESSION_NOT_FOUND"
  | "SESSION_ACTIVATING";

export class StreamingError extends Error {
  readonly code: StreamingErrorCode;

  constructor(code: StreamingErrorCode, message: string) {
    super(message);
    this.code = code;
  }
}
