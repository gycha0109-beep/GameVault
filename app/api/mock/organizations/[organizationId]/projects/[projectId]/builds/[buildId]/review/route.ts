import { readWorkspaceJson, runWorkspaceMock, workspaceProvider } from "@/lib/workspace/mock-http";

export const dynamic = "force-dynamic";

type Context = {
  params: Promise<{ organizationId: string; projectId: string; buildId: string }>;
};

export async function POST(request: Request, { params }: Context): Promise<Response> {
  return runWorkspaceMock(request, async (userId) => {
    const { organizationId, projectId, buildId } = await params;
    const body = await readWorkspaceJson(request);
    return {
      build: workspaceProvider.reviewBuild(userId, organizationId, projectId, buildId, { decision: body.decision, rightsConfirmed: body.rightsConfirmed, note: body.note }),
    };
  });
}
