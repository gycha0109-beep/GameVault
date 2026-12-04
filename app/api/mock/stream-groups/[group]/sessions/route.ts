import { mockApiEnabled, mockError, mockJson, parseStartRequest, provider } from "@/lib/streaming/mock-http";

type Context = { params: Promise<{ group: string }> };

export async function POST(request: Request, { params }: Context): Promise<Response> {
  if (!mockApiEnabled()) return new Response(null, { status: 404 });
  const contentType = request.headers.get("content-type")?.split(";")[0]?.trim().toLowerCase();
  if (contentType !== "application/json") {
    return mockJson({ error: { code: "INVALID_INPUT", message: "Content-Type은 application/json이어야 합니다." } }, 400);
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return mockJson({ error: { code: "INVALID_INPUT", message: "올바른 JSON 본문을 보내세요." } }, 400);
  }

  try {
    const { group } = await params;
    const { session, replayed } = await provider.start(parseStartRequest(group, body));
    return mockJson({ session, replayed }, replayed ? 200 : 201);
  } catch (error) {
    return mockError(error);
  }
}
