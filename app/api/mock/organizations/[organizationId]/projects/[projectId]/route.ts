import {
  readWorkspaceJson,
  runWorkspaceMock,
  workspaceProvider,
} from "@/lib/workspace/mock-http";

type Context = { params: Promise<{ organizationId: string; projectId: string }> };

export async function PATCH(request: Request, { params }: Context): Promise<Response> {
  return runWorkspaceMock(request, async (userId) => {
    const { organizationId, projectId } = await params;
    const body = await readWorkspaceJson(request);
    return {
      project: workspaceProvider.updateProject(userId, organizationId, projectId, {
        name: body.name,
        description: body.description,
      }),
    };
  });
}

export async function DELETE(request: Request, { params }: Context): Promise<Response> {
  return runWorkspaceMock(request, async (userId) => {
    const { organizationId, projectId } = await params;
    workspaceProvider.deleteProject(userId, organizationId, projectId);
    return { ok: true };
  });
}
