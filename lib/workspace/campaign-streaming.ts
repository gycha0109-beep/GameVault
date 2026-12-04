import { StreamingError } from "@/lib/streaming/provider";
import { WorkspaceError } from "./provider";

export function normalizeStreamingError(error: unknown): never {
  if (error instanceof StreamingError) {
    if (error.code === "INVALID_INPUT") {
      throw new WorkspaceError("INVALID_INPUT", error.message);
    }
    if (error.code === "SESSION_NOT_FOUND") {
      throw new WorkspaceError("NOT_FOUND", error.message);
    }
    throw new WorkspaceError("CONFLICT", error.message);
  }
  throw error;
}
