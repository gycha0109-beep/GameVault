import { runWorkspaceMock, workspaceProvider } from "@/lib/workspace/mock-http";

export async function GET(request: Request): Promise<Response> {
  return runWorkspaceMock(request, (userId) => workspaceProvider.getWorkspace(userId));
}
