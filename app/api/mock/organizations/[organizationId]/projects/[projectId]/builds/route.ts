import { mockApiEnabled } from "@/lib/streaming/mock-http";
import { runWorkspaceMock, workspaceProvider } from "@/lib/workspace/mock-http";
import { WorkspaceError } from "@/lib/workspace/provider";
import { MAX_BUILD_BYTES } from "@/lib/workspace/zip-validation";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type Context = {
  params: Promise<{ organizationId: string; projectId: string }>;
};

export async function GET(request: Request, { params }: Context): Promise<Response> {
  return runWorkspaceMock(request, async (userId) => {
    const { organizationId, projectId } = await params;
    return { builds: workspaceProvider.listBuilds(userId, organizationId, projectId) };
  });
}

export async function POST(request: Request, { params }: Context): Promise<Response> {
  if (!mockApiEnabled()) return new Response(null, { status: 404 });

  const contentLength = request.headers.get("content-length");
  if (contentLength && Number(contentLength) > MAX_BUILD_BYTES + 1024 * 1024) {
    return Response.json(
      { mode: "MOCK", error: { code: "PAYLOAD_TOO_LARGE", message: "ZIP 업로드는 50 MiB까지 가능합니다." } },
      { status: 413, headers: { "Cache-Control": "no-store", "X-GameVault-Mode": "MOCK" } },
    );
  }

  return runWorkspaceMock(request, async (userId) => {
    const { organizationId, projectId } = await params;
    const form = await request.formData().catch(() => {
      throw new WorkspaceError("INVALID_INPUT", "멀티파트 ZIP 업로드 요청을 읽을 수 없습니다.");
    });

    const file = form.get("file");
    if (!(file instanceof File)) {
      throw new WorkspaceError("INVALID_INPUT", "ZIP 파일을 선택하세요.");
    }
    if (file.size < 1) throw new WorkspaceError("INVALID_INPUT", "빈 파일은 등록할 수 없습니다.");
    if (file.size > MAX_BUILD_BYTES) {
      throw new WorkspaceError("PAYLOAD_TOO_LARGE", "ZIP 업로드는 50 MiB까지 가능합니다.");
    }

    const fileName = file.name
      .replace(/[\\/]/g, "_")
      .replace(/[^\p{L}\p{N}._ -]/gu, "_")
      .trim()
      .slice(0, 255);

    const bytes = new Uint8Array(await file.arrayBuffer());
    const build = workspaceProvider.uploadBuild(userId, organizationId, projectId, {
      fileName,
      fileSizeBytes: file.size,
      bytes,
      entryExecutable: form.get("entryExecutable"),
      engine: form.get("engine"),
      targetOS: form.get("targetOS"),
      resolution: form.get("resolution"),
      inputMode: form.get("inputMode"),
      clientUploadId: form.get("clientUploadId"),
    });

    return { build };
  }, 201);
}
