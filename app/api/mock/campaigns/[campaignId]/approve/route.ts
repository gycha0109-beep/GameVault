import { runWorkspaceMock, workspaceProvider } from "@/lib/workspace/mock-http";

export const dynamic = "force-dynamic";

type Context = {
  params: Promise<{ campaignId: string }>;
};

export async function POST(request: Request, { params }: Context): Promise<Response> {
  return runWorkspaceMock(request, async (userId) => {
    const { campaignId } = await params;
    return { campaign: workspaceProvider.approveCampaign(userId, campaignId) };
  });
}
