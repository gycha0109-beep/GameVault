import { MemoryWorkspaceProvider, WorkspaceError } from "./provider";
import { mockApiEnabled } from "@/lib/streaming/mock-http";

type WorkspaceAction = (userId: string) => unknown | Promise<unknown>;

const runtime = globalThis as typeof globalThis & {
  __gameVaultWorkspaceProvider?: MemoryWorkspaceProvider;
};

export const workspaceProvider =
  runtime.__gameVaultWorkspaceProvider ??= new MemoryWorkspaceProvider();

export function mockWorkspaceJson(data: unknown, status = 200): Response {
  return Response.json(
    { mode: "MOCK", ...((data && typeof data === "object" && !Array.isArray(data)) ? data : { data }) },
    {
      status,
      headers: {
        "Cache-Control": "no-store",
        "X-GameVault-Mode": "MOCK",
      },
    },
  );
}

export function workspaceErrorResponse(error: unknown): Response {
  if (error instanceof WorkspaceError) {
    const status = {
      UNAUTHENTICATED: 401,
      NOT_FOUND: 404,
      FORBIDDEN: 403,
      INVALID_INPUT: 400,
      CONFLICT: 409,
      PAYLOAD_TOO_LARGE: 413,
    }[error.code];
    return mockWorkspaceJson({ error: { code: error.code, message: error.message } }, status);
  }
  return mockWorkspaceJson({
    error: { code: "INTERNAL_ERROR", message: "요청을 처리하지 못했습니다." },
  }, 500);
}

export async function runWorkspaceMock(
  request: Request,
  action: WorkspaceAction,
  status = 200,
): Promise<Response> {
  if (!mockApiEnabled()) return new Response(null, { status: 404 });
  try {
    const userId = request.headers.get("x-gamevault-mock-user") ?? "usr-owner";
    if (userId.length < 1 || userId.length > 128) {
      throw new WorkspaceError("INVALID_INPUT", "테스트 사용자 식별자가 올바르지 않습니다.");
    }
    return mockWorkspaceJson(await action(userId), status);
  } catch (error) {
    return workspaceErrorResponse(error);
  }
}

export async function readWorkspaceJson(request: Request): Promise<Record<string, unknown>> {
  const contentType = request.headers.get("content-type")?.split(";")[0]?.trim().toLowerCase();
  if (contentType !== "application/json") {
    throw new WorkspaceError("INVALID_INPUT", "Content-Type은 application/json이어야 합니다.");
  }
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    throw new WorkspaceError("INVALID_INPUT", "올바른 JSON 본문을 보내세요.");
  }
  if (!body || typeof body !== "object" || Array.isArray(body)) {
    throw new WorkspaceError("INVALID_INPUT", "JSON 객체를 보내세요.");
  }
  return body as Record<string, unknown>;
}
