import {
  readWorkspaceJson,
  runWorkspaceMock,
  workspaceProvider,
} from "@/lib/workspace/mock-http";

type Context = { params: Promise<{ organizationId: string }> };

export async function POST(request: Request, { params }: Context): Promise<Response> {
  return runWorkspaceMock(request, async (userId) => {
    const { organizationId } = await params;
    const body = await readWorkspaceJson(request);
    return {
      membership: workspaceProvider.addMember(userId, organizationId, body.userId, body.role),
    };
  }, 201);
}
