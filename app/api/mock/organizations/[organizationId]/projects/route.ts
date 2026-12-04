import {
  readWorkspaceJson,
  runWorkspaceMock,
  workspaceProvider,
} from "@/lib/workspace/mock-http";

type Context = { params: Promise<{ organizationId: string }> };

export async function GET(request: Request, { params }: Context): Promise<Response> {
  return runWorkspaceMock(request, async (userId) => {
    const { organizationId } = await params;
    return { projects: workspaceProvider.listProjects(userId, organizationId) };
  });
}

export async function POST(request: Request, { params }: Context): Promise<Response> {
  return runWorkspaceMock(request, async (userId) => {
    const { organizationId } = await params;
    const body = await readWorkspaceJson(request);
    return {
      project: workspaceProvider.createProject(userId, organizationId, {
        name: body.name,
        description: body.description,
      }),
    };
  }, 201);
}
