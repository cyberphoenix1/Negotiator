import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/db";
import { handleApiError, requireApiSession } from "@/modules/auth/guards";
import { startNegotiationForProposal } from "@/modules/agent/orchestrator";

const startSchema = z.object({
  proposalId: z.string().min(1),
});

export async function POST(req: Request) {
  try {
    const session = await requireApiSession(["CLIENT"]);
    const body = await req.json();
    const parsed = startSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json({ error: "Invalid proposalId" }, { status: 400 });
    }

    const proposal = await prisma.proposal.findUnique({
      where: { id: parsed.data.proposalId },
      include: { task: { select: { clientId: true } } },
    });
    if (!proposal) {
      return NextResponse.json({ error: "Proposal not found" }, { status: 404 });
    }
    if (proposal.task.clientId !== session.userId) {
      return NextResponse.json({ error: "Forbidden" }, { status: 403 });
    }

    const result = await startNegotiationForProposal({
      proposalId: proposal.id,
      actorId: session.userId,
      actorRole: "CLIENT",
    });

    return NextResponse.json(result, { status: result.alreadyExists ? 200 : 201 });
  } catch (error) {
    if (error instanceof Error && !error.message.includes("prisma")) {
      return NextResponse.json({ error: error.message }, { status: 400 });
    }
    return handleApiError(error);
  }
}
