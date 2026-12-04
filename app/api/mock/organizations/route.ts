import {
  readWorkspaceJson,
  runWorkspaceMock,
  workspaceProvider,
} from "@/lib/workspace/mock-http";

export async function POST(request: Request): Promise<Response> {
  return runWorkspaceMock(request, async (userId) => {
    const body = await readWorkspaceJson(request);
    return { organization: workspaceProvider.createOrganization(userId, body.name) };
  }, 201);
}
