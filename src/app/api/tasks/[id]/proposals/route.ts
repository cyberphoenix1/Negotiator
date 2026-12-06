import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/db";
import { handleApiError, requireApiSession } from "@/modules/auth/guards";
import { startNegotiationForProposal } from "@/modules/agent/orchestrator";

const createProposalSchema = z.object({
  proposedPriceCents: z.number().int().positive().max(100_000_000),
  estimatedDays: z.number().int().min(1).max(90),
  pitch: z.string().min(10).max(3000),
});

export async function GET(
  _req: Request,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const session = await requireApiSession();
    const { id: taskId } = await context.params;

    const task = await prisma.task.findUnique({
      where: { id: taskId },
      select: { id: true, clientId: true },
    });
    if (!task) {
      return NextResponse.json({ error: "Task not found" }, { status: 404 });
    }

    if (session.role === "CLIENT") {
      if (task.clientId !== session.userId) {
        return NextResponse.json({ error: "Forbidden" }, { status: 403 });
      }
      const proposals = await prisma.proposal.findMany({
        where: { taskId },
        include: {
          freelancer: {
            select: {
              id: true,
              name: true,
              freelancerProfile: { include: { reputationScores: true } },
            },
          },
          negotiation: { select: { id: true, status: true, roundCount: true, currentOfferCents: true } },
        },
        orderBy: { createdAt: "desc" },
      });
      return NextResponse.json({ proposals });
    }

    if (session.role === "FREELANCER") {
      const proposal = await prisma.proposal.findUnique({
        where: { taskId_freelancerId: { taskId, freelancerId: session.userId } },
      });
      return NextResponse.json({ proposals: proposal ? [proposal] : [] });
    }

    const proposals = await prisma.proposal.findMany({
      where: { taskId },
      include: { freelancer: { select: { id: true, name: true } } },
    });
    return NextResponse.json({ proposals });
  } catch (error) {
    return handleApiError(error);
  }
}

export async function POST(
  req: Request,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const session = await requireApiSession(["FREELANCER"]);
    const { id: taskId } = await context.params;

    const body = await req.json();
    const parsed = createProposalSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: "Invalid proposal input", details: parsed.error.flatten() },
        { status: 400 }
      );
    }

    const task = await prisma.task.findUnique({
      where: { id: taskId },
      include: { transaction: { select: { id: true, state: true } } },
    });
    if (!task || !task.transaction) {
      return NextResponse.json({ error: "Task not found" }, { status: 404 });
    }

    if (!["PUBLISHED", "NEGOTIATING"].includes(task.transaction.state)) {
      return NextResponse.json(
        { error: `Task is not accepting proposals (current state: ${task.transaction.state})` },
        { status: 400 }
      );
    }

    const existing = await prisma.proposal.findUnique({
      where: { taskId_freelancerId: { taskId, freelancerId: session.userId } },
    });
    if (existing) {
      return NextResponse.json(
        { error: "You have already submitted a proposal for this task." },
        { status: 409 }
      );
    }

    const proposal = await prisma.proposal.create({
      data: {
        taskId,
        freelancerId: session.userId,
        proposedPriceCents: parsed.data.proposedPriceCents,
        estimatedDays: parsed.data.estimatedDays,
        pitch: parsed.data.pitch.trim(),
        status: "PENDING",
      },
    });

    // If task is PUBLISHED and not currently negotiating another proposal,
    // autonomously launch the BidPilot Gemini negotiator immediately.
    let negotiation = null;
    if (task.transaction.state === "PUBLISHED") {
      try {
        const started = await startNegotiationForProposal({
          proposalId: proposal.id,
          actorId: "bidpilot-agent",
          actorRole: "AGENT",
        });
        negotiation = started.negotiation;
      } catch (err) {
        console.warn("[Auto-start negotiation skipped]", err);
      }
    }

    return NextResponse.json({ proposal, negotiation }, { status: 201 });
  } catch (error) {
    return handleApiError(error);
  }
}
