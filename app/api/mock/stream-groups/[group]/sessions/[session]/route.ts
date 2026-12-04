import {
  mockApiEnabled,
  mockError,
  mockJson,
  mockNoContent,
  parseSessionReference,
  provider,
} from "@/lib/streaming/mock-http";

type Context = { params: Promise<{ group: string; session: string }> };

export async function GET(_request: Request, { params }: Context): Promise<Response> {
  if (!mockApiEnabled()) return new Response(null, { status: 404 });
  try {
    const { group, session } = await params;
    return mockJson({ session: await provider.get(parseSessionReference(group, session)) });
  } catch (error) {
    return mockError(error);
  }
}

export async function DELETE(_request: Request, { params }: Context): Promise<Response> {
  if (!mockApiEnabled()) return new Response(null, { status: 404 });
  try {
    const { group, session } = await params;
    await provider.terminate(parseSessionReference(group, session));
    return mockNoContent();
  } catch (error) {
    return mockError(error);
  }
}
