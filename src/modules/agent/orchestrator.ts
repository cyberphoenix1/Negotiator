import { NegotiationAction, NegotiationActorRole, NegotiationStatus, Prisma } from "@prisma/client";
import { prisma } from "@/lib/db";
import { lockAgreementAndReserveEscrow } from "@/modules/agreement/lock";
import { formatCents } from "@/modules/escrow/money";
import { transitionTransaction } from "@/modules/state-machine/service";
import {
  runGeminiNegotiationTurn,
  type AgentNegotiationContext,
} from "./negotiator";

async function buildAgentContext(
  negotiationId: string,
  proposalId: string,
  roundNumber: number,
  lastAgentOfferCents: number | null,
  lastFreelancerOfferCents: number
): Promise<AgentNegotiationContext> {
  const proposal = await prisma.proposal.findUniqueOrThrow({
    where: { id: proposalId },
    include: {
      task: {
        include: {
          privateEvalConfig: true,
        },
      },
      freelancer: {
        select: {
          id: true,
          name: true,
          freelancerProfile: {
            include: {
              reputationScores: true,
              reputationEvidence: {
                orderBy: { createdAt: "desc" },
                take: 5,
              },
            },
          },
        },
      },
    },
  });

  const historyRows = await prisma.negotiationMessage.findMany({
    where: { negotiationId },
    orderBy: { createdAt: "asc" },
  });

  const benchmarks = await prisma.transaction.findMany({
    where: {
      state: "SETTLED",
      agreedAmountCents: { not: null },
      task: { category: proposal.task.category },
    },
    select: {
      agreedAmountCents: true,
      maxBudgetCents: true,
      task: { select: { title: true, complexity: true } },
    },
    orderBy: { settledAt: "desc" },
    take: 5,
  });

  const catScore =
    proposal.freelancer.freelancerProfile?.reputationScores.find(
      (s) => s.category === proposal.task.category
    ) ?? null;

  const weightsRaw = (proposal.task.privateEvalConfig?.weightsJson ?? {
    quality: 0.45,
    reliability: 0.35,
    price: 0.2,
  }) as { quality: number; reliability: number; price: number };

  const deliverables = Array.isArray(proposal.task.deliverablesJson)
    ? (proposal.task.deliverablesJson as string[])
    : [];

  return {
    taskTitle: proposal.task.title,
    taskDescription: proposal.task.description,
    category: proposal.task.category,
    complexity: proposal.task.complexity,
    deliverables,
    clientMaxBudgetCents: proposal.task.maxBudgetCents,
    privateNotes: proposal.task.privateEvalConfig?.internalNotes ?? "",
    priorityBias: proposal.task.privateEvalConfig?.priorityBias ?? "BALANCED",
    weights: weightsRaw,
    freelancerName: proposal.freelancer.name,
    freelancerHeadline: proposal.freelancer.freelancerProfile?.headline ?? "Freelancer",
    reputation: catScore
      ? {
          qualityScore: catScore.qualityScore,
          reliabilityScore: catScore.reliabilityScore,
          priceCompetitivenessScore: catScore.priceCompetitivenessScore,
          confidence: catScore.confidence,
          sampleCount: catScore.sampleCount,
        }
      : null,
    recentEvidence:
      proposal.freelancer.freelancerProfile?.reputationEvidence.map((e) => ({
        scoreAxis: e.scoreAxis,
        delta: e.delta,
        reason: e.reason,
      })) ?? [],
    comparableBenchmarks: benchmarks.map((b) => ({
      title: b.task.title,
      complexity: b.task.complexity,
      agreedAmountCents: b.agreedAmountCents!,
      maxBudgetCents: b.maxBudgetCents,
    })),
    proposedPriceCents: proposal.proposedPriceCents,
    estimatedDays: proposal.estimatedDays,
    proposalPitch: proposal.pitch,
    roundNumber,
    maxRounds: 6,
    lastAgentOfferCents,
    lastFreelancerOfferCents,
    history: historyRows.map((h) => ({
      roundNumber: h.roundNumber,
      senderRole: h.senderRole,
      action: h.action,
      offerPriceCents: h.offerPriceCents,
      publicMessage: h.publicMessage,
    })),
  };
}

/**
 * Starts an AI negotiation for a PENDING proposal and executes the agent's opening turn.
 */
export async function startNegotiationForProposal(params: {
  proposalId: string;
  actorId: string;
  actorRole: "CLIENT" | "AGENT";
}) {
  const proposal = await prisma.proposal.findUnique({
    where: { id: params.proposalId },
    include: {
      task: { include: { transaction: true } },
      freelancer: { select: { id: true, name: true } },
      negotiation: true,
    },
  });

  if (!proposal || !proposal.task.transaction) {
    throw new Error("Proposal or transaction not found");
  }
  if (proposal.negotiation) {
    return { negotiation: proposal.negotiation, alreadyExists: true };
  }

  const txn = proposal.task.transaction;
  if (txn.state !== "PUBLISHED") {
    throw new Error(
      `Cannot start negotiation while transaction is in state ${txn.state}`
    );
  }

  // 1. Create Negotiation, transition PUBLISHED -> NEGOTIATING, record initial proposal msg
  const negotiation = await prisma.$transaction(async (tx) => {
    await tx.proposal.update({
      where: { id: proposal.id },
      data: { status: "NEGOTIATING" },
    });

    await transitionTransaction({
      transactionId: txn.id,
      toState: "NEGOTIATING",
      actorId: params.actorId,
      actorRole: params.actorRole,
      reason: `Agent initiated negotiation with ${proposal.freelancer.name}`,
      overrides: { hasActiveProposal: true },
      updateData: { activeProposalId: proposal.id },
      tx,
    });

    const created = await tx.negotiation.create({
      data: {
        taskId: proposal.taskId,
        proposalId: proposal.id,
        transactionId: txn.id,
        roundCount: 1,
        maxRounds: 6,
        status: NegotiationStatus.ACTIVE,
        currentOfferCents: proposal.proposedPriceCents,
        lastActorRole: NegotiationActorRole.FREELANCER,
      },
    });

    await tx.negotiationMessage.create({
      data: {
        negotiationId: created.id,
        roundNumber: 1,
        senderRole: NegotiationActorRole.FREELANCER,
        action: NegotiationAction.PROPOSAL,
        offerPriceCents: proposal.proposedPriceCents,
        publicMessage: proposal.pitch,
      },
    });

    return created;
  });

  // 2. Run Gemini Agent opening turn
  const ctx = await buildAgentContext(
    negotiation.id,
    proposal.id,
    1,
    null,
    proposal.proposedPriceCents
  );
  const { decision, guardrailNotes, modelUsed } = await runGeminiNegotiationTurn(ctx);

  // 3. Persist agent decision and update state if ACCEPT or WALK_AWAY/REJECT
  const updated = await applyAgentTurnOutcome({
    negotiationId: negotiation.id,
    transactionId: txn.id,
    taskId: proposal.taskId,
    proposalId: proposal.id,
    freelancerId: proposal.freelancerId,
    roundNumber: 1,
    decision,
    guardrailNotes,
    modelUsed,
  });

  return { negotiation: updated, alreadyExists: false };
}

/**
 * Processes a real freelancer's turn (ACCEPT | REJECT | COUNTER) and automatically runs
 * the Gemini agent's next turn on COUNTER.
 */
export async function processFreelancerTurn(params: {
  negotiationId: string;
  freelancerId: string;
  action: "ACCEPT" | "REJECT" | "COUNTER";
  priceCents?: number;
  message: string;
}) {
  const negotiation = await prisma.negotiation.findUnique({
    where: { id: params.negotiationId },
    include: {
      proposal: true,
      transaction: true,
      messages: { orderBy: { createdAt: "desc" } },
    },
  });

  if (!negotiation) {
    throw new Error("Negotiation not found");
  }
  if (negotiation.proposal.freelancerId !== params.freelancerId) {
    throw new Error("Forbidden: not your negotiation");
  }
  if (negotiation.status !== "ACTIVE") {
    throw new Error(`Negotiation is already ${negotiation.status}`);
  }

  const nextRound = negotiation.roundCount + 1;

  if (params.action === "ACCEPT") {
    const lastAgentOffer = negotiation.messages.find(
      (m) => m.senderRole === "AGENT" && m.offerPriceCents !== null
    );
    const agreedCents = lastAgentOffer?.offerPriceCents ?? negotiation.currentOfferCents;
    if (!agreedCents || agreedCents <= 0 || agreedCents > negotiation.transaction.maxBudgetCents) {
      throw new Error("No valid agent offer available to accept.");
    }

    await prisma.$transaction(async (tx) => {
      await tx.negotiationMessage.create({
        data: {
          negotiationId: negotiation.id,
          roundNumber: nextRound,
          senderRole: NegotiationActorRole.FREELANCER,
          action: NegotiationAction.ACCEPT,
          offerPriceCents: agreedCents,
          publicMessage: params.message.trim() || `Accepted offer of ${formatCents(agreedCents)}.`,
        },
      });

      await tx.negotiation.update({
        where: { id: negotiation.id },
        data: {
          roundCount: nextRound,
          status: NegotiationStatus.AGREED,
          currentOfferCents: agreedCents,
          lastActorRole: NegotiationActorRole.FREELANCER,
        },
      });

      await tx.agentActivityLog.create({
        data: {
          taskId: negotiation.taskId,
          transactionId: negotiation.transactionId,
          negotiationId: negotiation.id,
          eventType: "NEGOTIATION_AGREED",
          summary: `Freelancer accepted offer of ${formatCents(agreedCents)}. Agreement locked.`,
          privateReasoning: `Savings achieved: ${formatCents(
            negotiation.transaction.maxBudgetCents - agreedCents
          )}.`,
        },
      });

      await lockAgreementAndReserveEscrow({
        transactionId: negotiation.transactionId,
        proposalId: negotiation.proposalId,
        freelancerId: params.freelancerId,
        agreedPriceCents: agreedCents,
        actorId: params.freelancerId,
        actorRole: "FREELANCER",
        tx,
      });
    });

    return prisma.negotiation.findUniqueOrThrow({
      where: { id: negotiation.id },
      include: { messages: { orderBy: { createdAt: "asc" } } },
    });
  }

  if (params.action === "REJECT") {
    await prisma.$transaction(async (tx) => {
      await tx.negotiationMessage.create({
        data: {
          negotiationId: negotiation.id,
          roundNumber: nextRound,
          senderRole: NegotiationActorRole.FREELANCER,
          action: NegotiationAction.REJECT,
          offerPriceCents: null,
          publicMessage: params.message.trim() || "Declined offer and ended negotiation.",
        },
      });

      await tx.negotiation.update({
        where: { id: negotiation.id },
        data: {
          roundCount: nextRound,
          status: NegotiationStatus.FAILED_FREELANCER_REJECTED,
          lastActorRole: NegotiationActorRole.FREELANCER,
        },
      });

      await tx.proposal.update({
        where: { id: negotiation.proposalId },
        data: { status: "REJECTED" },
      });

      await tx.agentActivityLog.create({
        data: {
          taskId: negotiation.taskId,
          transactionId: negotiation.transactionId,
          negotiationId: negotiation.id,
          eventType: "NEGOTIATION_FAILED",
          summary: "Freelancer rejected the offer. Task returned to PUBLISHED for other proposals.",
          privateReasoning: "Freelancer declined; returning transaction to PUBLISHED.",
        },
      });

      await transitionTransaction({
        transactionId: negotiation.transactionId,
        toState: "PUBLISHED",
        actorId: params.freelancerId,
        actorRole: "FREELANCER",
        reason: "Freelancer rejected offer; task reopened for other proposals",
        updateData: { activeProposalId: null },
        tx,
      });
    });

    return prisma.negotiation.findUniqueOrThrow({
      where: { id: negotiation.id },
      include: { messages: { orderBy: { createdAt: "asc" } } },
    });
  }

  // COUNTER
  if (!params.priceCents || !Number.isInteger(params.priceCents) || params.priceCents <= 0) {
    throw new Error("Counter offer requires a positive integer price in cents.");
  }

  await prisma.$transaction(async (tx) => {
    await tx.negotiationMessage.create({
      data: {
        negotiationId: negotiation.id,
        roundNumber: nextRound,
        senderRole: NegotiationActorRole.FREELANCER,
        action: NegotiationAction.COUNTER,
        offerPriceCents: params.priceCents,
        publicMessage: params.message.trim(),
      },
    });

    await tx.negotiation.update({
      where: { id: negotiation.id },
      data: {
        roundCount: nextRound,
        currentOfferCents: params.priceCents,
        lastActorRole: NegotiationActorRole.FREELANCER,
      },
    });
  });

  const lastAgentOffer = negotiation.messages.find(
    (m) => m.senderRole === "AGENT" && m.offerPriceCents !== null
  );

  const ctx = await buildAgentContext(
    negotiation.id,
    negotiation.proposalId,
    nextRound,
    lastAgentOffer?.offerPriceCents ?? null,
    params.priceCents
  );
  const { decision, guardrailNotes, modelUsed } = await runGeminiNegotiationTurn(ctx);

  await applyAgentTurnOutcome({
    negotiationId: negotiation.id,
    transactionId: negotiation.transactionId,
    taskId: negotiation.taskId,
    proposalId: negotiation.proposalId,
    freelancerId: params.freelancerId,
    roundNumber: nextRound,
    decision,
    guardrailNotes,
    modelUsed,
  });

  return prisma.negotiation.findUniqueOrThrow({
    where: { id: negotiation.id },
    include: { messages: { orderBy: { createdAt: "asc" } } },
  });
}

async function applyAgentTurnOutcome(params: {
  negotiationId: string;
  transactionId: string;
  taskId: string;
  proposalId: string;
  freelancerId: string;
  roundNumber: number;
  decision: {
    action: "OFFER" | "ACCEPT" | "REJECT" | "ASK_JUSTIFICATION" | "WALK_AWAY";
    priceCents?: number | null;
    publicMessage: string;
    privateReasoning: string;
  };
  guardrailNotes: string[];
  modelUsed: string;
}) {
  const { decision } = params;
  const actionEnum = decision.action as NegotiationAction;

  return prisma.$transaction(async (tx) => {
    await tx.negotiationMessage.create({
      data: {
        negotiationId: params.negotiationId,
        roundNumber: params.roundNumber,
        senderRole: NegotiationActorRole.AGENT,
        action: actionEnum,
        offerPriceCents: decision.priceCents ?? null,
        publicMessage: decision.publicMessage,
        privateReasoning: decision.privateReasoning,
      },
    });

    await tx.agentActivityLog.create({
      data: {
        taskId: params.taskId,
        transactionId: params.transactionId,
        negotiationId: params.negotiationId,
        eventType: `AGENT_${decision.action}`,
        summary: `Round ${params.roundNumber}: Agent chose ${decision.action}${
          decision.priceCents ? ` at ${formatCents(decision.priceCents)}` : ""
        }`,
        privateReasoning: decision.privateReasoning,
        metadataJson: {
          modelUsed: params.modelUsed,
          guardrailNotes: params.guardrailNotes,
          roundNumber: params.roundNumber,
        } as Prisma.InputJsonValue,
      },
    });

    if (decision.action === "ACCEPT" && decision.priceCents) {
      const neg = await tx.negotiation.update({
        where: { id: params.negotiationId },
        data: {
          status: NegotiationStatus.AGREED,
          currentOfferCents: decision.priceCents,
          lastActorRole: NegotiationActorRole.AGENT,
        },
      });

      await lockAgreementAndReserveEscrow({
        transactionId: params.transactionId,
        proposalId: params.proposalId,
        freelancerId: params.freelancerId,
        agreedPriceCents: decision.priceCents,
        actorId: "bidpilot-agent",
        actorRole: "AGENT",
        tx,
      });

      return neg;
    }

    if (decision.action === "WALK_AWAY" || decision.action === "REJECT") {
      const status =
        params.roundNumber >= 6
          ? NegotiationStatus.FAILED_MAX_ROUNDS
          : NegotiationStatus.FAILED_AGENT_WALKED;

      const neg = await tx.negotiation.update({
        where: { id: params.negotiationId },
        data: {
          status,
          lastActorRole: NegotiationActorRole.AGENT,
        },
      });

      await tx.proposal.update({
        where: { id: params.proposalId },
        data: { status: "REJECTED" },
      });

      await transitionTransaction({
        transactionId: params.transactionId,
        toState: "PUBLISHED",
        actorId: "bidpilot-agent",
        actorRole: "AGENT",
        reason: `Agent ended negotiation (${decision.action}); task open for other proposals`,
        updateData: { activeProposalId: null },
        tx,
      });

      return neg;
    }

    // OFFER or ASK_JUSTIFICATION -> remain ACTIVE
    return tx.negotiation.update({
      where: { id: params.negotiationId },
      data: {
        ...(decision.priceCents ? { currentOfferCents: decision.priceCents } : {}),
        lastActorRole: NegotiationActorRole.AGENT,
      },
    });
  });
}
