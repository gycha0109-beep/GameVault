import {
  readWorkspaceJson,
  runWorkspaceMock,
  workspaceProvider,
} from "@/lib/workspace/mock-http";

type Context = { params: Promise<{ organizationId: string; userId: string }> };

export async function PATCH(request: Request, { params }: Context): Promise<Response> {
  return runWorkspaceMock(request, async (actorId) => {
    const { organizationId, userId } = await params;
    const body = await readWorkspaceJson(request);
    return {
      membership: workspaceProvider.updateMemberRole(actorId, organizationId, userId, body.role),
    };
  });
}

export async function DELETE(request: Request, { params }: Context): Promise<Response> {
  return runWorkspaceMock(request, async (actorId) => {
    const { organizationId, userId } = await params;
    workspaceProvider.removeMember(actorId, organizationId, userId);
    return { ok: true };
  });
}
