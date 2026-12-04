import { parseStartRequest, provider as streamProvider } from "@/lib/streaming/mock-http";
import { normalizeStreamingError } from "@/lib/workspace/campaign-streaming";
import { readWorkspaceJson, runWorkspaceMock, workspaceProvider } from "@/lib/workspace/mock-http";

export const dynamic = "force-dynamic";

type Context = {
  params: Promise<{ campaignId: string }>;
};

export async function POST(request: Request, { params }: Context): Promise<Response> {
  return runWorkspaceMock(request, async (userId) => {
    const { campaignId } = await params;
    const body = await readWorkspaceJson(request);
    const clientToken = typeof body.clientToken === "string" ? body.clientToken : "";

    workspaceProvider.reserveCampaignSession(userId, campaignId, clientToken);
    try {
      const campaign = workspaceProvider.getCampaignForStream(userId, campaignId);
      const startRequest = parseStartRequest(campaign.streamGroupIdentifier, {
        applicationIdentifier: campaign.applicationIdentifier,
        protocol: "WebRTC",
        signalRequest: "NO_CLIENT_CONNECTION",
        clientToken,
      });
      const result = await streamProvider.start(startRequest);
      workspaceProvider.recordCampaignSession(
        userId,
        campaignId,
        clientToken,
        result.session.streamSessionIdentifier,
        result.session.status,
      );
      return { campaignId, session: result.session, replayed: result.replayed };
    } catch (error) {
      try {
        workspaceProvider.releaseCampaignSessionReservation(userId, campaignId, clientToken);
      } catch {
        // Preserve the original streaming error if the reservation was already removed.
      }
      normalizeStreamingError(error);
    }
  }, 201);
}
