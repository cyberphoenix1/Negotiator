import { NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { handleApiError, requireApiSession } from "@/modules/auth/guards";
import { getEscrowProvider } from "@/modules/escrow";
import {
  serializeNegotiationMessageForFreelancer,
  serializeTaskForFreelancer,
} from "@/modules/auth/serializers";

export async function GET(
  _req: Request,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const session = await requireApiSession();
    const { id } = await context.params;

    const task = await prisma.task.findUnique({
      where: { id },
      include: {
        client: { select: { id: true, name: true } },
        acceptanceChecks: { orderBy: { orderIndex: "asc" } },
        privateEvalConfig: true,
        transaction: {
          include: {
            events: { orderBy: { createdAt: "asc" } },
            agreement: true,
            activityLogs: { orderBy: { createdAt: "desc" } },
            disputes: { orderBy: { createdAt: "desc" } },
          },
        },
        proposals: {
          include: {
            freelancer: {
              select: {
                id: true,
                name: true,
                freelancerProfile: { include: { reputationScores: true } },
              },
            },
            negotiation: {
              include: { messages: { orderBy: { createdAt: "asc" } } },
            },
          },
          orderBy: { createdAt: "desc" },
        },
      },
    });

    if (!task) {
      return NextResponse.json({ error: "Task not found" }, { status: 404 });
    }

    if (session.role === "CLIENT") {
      if (task.clientId !== session.userId) {
        return NextResponse.json({ error: "Forbidden" }, { status: 403 });
      }
      const escrow = getEscrowProvider();
      const ledgerEntries = task.transaction
        ? await escrow.getTransactionLedgerEntries(task.transaction.id)
        : [];
      return NextResponse.json({
        task,
        ledgerEntries,
        escrow: { isSimulated: escrow.isSimulated, providerName: escrow.providerName },
      });
    }

    if (session.role === "FREELANCER") {
      const safeTask = serializeTaskForFreelancer(task);
      const myProposal = task.proposals.find((p) => p.freelancerId === session.userId) ?? null;
      return NextResponse.json({
        task: safeTask,
        myProposal: myProposal
          ? {
              id: myProposal.id,
              proposedPriceCents: myProposal.proposedPriceCents,
              estimatedDays: myProposal.estimatedDays,
              pitch: myProposal.pitch,
              status: myProposal.status,
              createdAt: myProposal.createdAt,
              negotiation: myProposal.negotiation
                ? {
                    id: myProposal.negotiation.id,
                    status: myProposal.negotiation.status,
                    roundCount: myProposal.negotiation.roundCount,
                    maxRounds: myProposal.negotiation.maxRounds,
                    currentOfferCents: myProposal.negotiation.currentOfferCents,
                    messages: myProposal.negotiation.messages.map(
                      serializeNegotiationMessageForFreelancer
                    ),
                  }
                : null,
            }
          : null,
      });
    }

    // ADMIN
    return NextResponse.json({ task });
  } catch (error) {
    return handleApiError(error);
  }
}
