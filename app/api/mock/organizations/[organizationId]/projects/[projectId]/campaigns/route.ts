import { readWorkspaceJson, runWorkspaceMock, workspaceProvider } from "@/lib/workspace/mock-http";

export const dynamic = "force-dynamic";

type Context = {
  params: Promise<{ organizationId: string; projectId: string }>;
};

export async function GET(request: Request, { params }: Context): Promise<Response> {
  return runWorkspaceMock(request, async (userId) => {
    const { organizationId, projectId } = await params;
    return {
      campaigns: workspaceProvider.listCampaigns(userId, organizationId, projectId),
    };
  });
}

export async function POST(request: Request, { params }: Context): Promise<Response> {
  return runWorkspaceMock(request, async (userId) => {
    const { organizationId, projectId } = await params;
    const body = await readWorkspaceJson(request);
    const buildId = typeof body.buildId === "string" ? body.buildId : "";
    return {
      campaign: workspaceProvider.createCampaign(userId, organizationId, projectId, buildId, { name: body.name, description: body.description, scheduledAt: body.scheduledAt, maxParticipants: body.maxParticipants, maxConcurrentSessions: body.maxConcurrentSessions, sessionDurationMinutes: body.sessionDurationMinutes, ndaRequired: body.ndaRequired }),
    };
  }, 201);
}
