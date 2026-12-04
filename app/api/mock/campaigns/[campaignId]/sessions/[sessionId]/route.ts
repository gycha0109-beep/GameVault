import { parseSessionReference, provider as streamProvider } from "@/lib/streaming/mock-http";
import { normalizeStreamingError } from "@/lib/workspace/campaign-streaming";
import { runWorkspaceMock, workspaceProvider } from "@/lib/workspace/mock-http";

export const dynamic = "force-dynamic";

type Context = {
  params: Promise<{ campaignId: string; sessionId: string }>;
};

export async function GET(request: Request, { params }: Context): Promise<Response> {
  return runWorkspaceMock(request, async (userId) => {
    const { campaignId, sessionId } = await params;
    const campaign = workspaceProvider.getCampaignForStream(userId, campaignId);
    const reference = parseSessionReference(campaign.streamGroupIdentifier, sessionId);
    try {
      const session = await streamProvider.get(reference);
      workspaceProvider.updateCampaignSessionStatus(
        userId,
        campaignId,
        sessionId,
        session.status,
      );
      return { campaignId, session };
    } catch (error) {
      normalizeStreamingError(error);
    }
  });
}

export async function DELETE(request: Request, { params }: Context): Promise<Response> {
  return runWorkspaceMock(request, async (userId) => {
    const { campaignId, sessionId } = await params;
    const campaign = workspaceProvider.getCampaignForStream(userId, campaignId);
    const reference = parseSessionReference(campaign.streamGroupIdentifier, sessionId);
    try {
      await streamProvider.terminate(reference);
      const session = await streamProvider.get(reference);
      workspaceProvider.updateCampaignSessionStatus(
        userId,
        campaignId,
        sessionId,
        session.status,
      );
      return { campaignId, session };
    } catch (error) {
      normalizeStreamingError(error);
    }
  });
}
