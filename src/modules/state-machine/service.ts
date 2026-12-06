import { Prisma, TransactionState } from "@prisma/client";
import { prisma } from "@/lib/db";
import { getEscrowProvider, type EscrowOpResult } from "@/modules/escrow";
import {
  StateTransitionError,
  validateTransition,
  type StateActorRole,
  type TransitionGuardContext,
} from "./transitions";

export interface EscrowTransitionParams {
  disputeResolutionSplit?: {
    freelancerPayoutCents: number;
    clientRefundCents: number;
    payCommission: boolean;
  };
  disputeHoldReason?: string;
}

export interface TransitionTransactionParams {
  transactionId: string;
  toState: TransactionState;
  actorId?: string | null;
  actorRole: StateActorRole;
  reason: string;
  metadata?: Record<string, unknown>;
  overrides?: Partial<TransitionGuardContext>;
  updateData?: Prisma.TransactionUpdateInput;
  escrowParams?: EscrowTransitionParams;
  tx?: Prisma.TransactionClient;
}

/**
 * Single authoritative entry point for all Transaction state changes and escrow money operations.
 * Verifies transition rules & guards first, executes any required EscrowProvider operation,
 * updates Transaction.state, and appends a TransactionEvent audit row atomically.
 */
export async function transitionTransaction(params: TransitionTransactionParams) {
  const escrow = getEscrowProvider();

  const execute = async (db: Prisma.TransactionClient) => {
    const txn = await db.transaction.findUnique({
      where: { id: params.transactionId },
      include: {
        task: { select: { title: true, commissionAcknowledged: true, revisionLimit: true } },
        agreement: { select: { id: true } },
        deliveries: { select: { id: true }, take: 1 },
        evaluations: { select: { id: true }, take: 1 },
        disputes: { select: { id: true, status: true }, orderBy: { createdAt: "desc" }, take: 1 },
      },
    });

    if (!txn) {
      throw new StateTransitionError("Transaction not found", 404);
    }

    const isFunded =
      txn.state !== "CREATED" || (await escrow.hasFundedTransaction(txn.id, db));

    const latestDispute = txn.disputes[0];
    const disputeResolved = latestDispute
      ? latestDispute.status !== "OPEN" && latestDispute.status !== "UNDER_REVIEW"
      : false;

    const ctx: TransitionGuardContext = {
      currentState: txn.state,
      maxBudgetCents: txn.maxBudgetCents,
      agreedAmountCents: txn.agreedAmountCents,
      commissionAcknowledged: txn.task.commissionAcknowledged,
      isFunded,
      hasActiveProposal: Boolean(txn.activeProposalId),
      hasLockedAgreement: Boolean(txn.agreement),
      hasDelivery: txn.deliveries.length > 0,
      hasEvaluation: txn.evaluations.length > 0,
      revisionsUsed: txn.revisionsUsed,
      revisionLimit: txn.task.revisionLimit,
      hasDispute: txn.disputes.length > 0,
      disputeResolved,
      reviewDeadlinePassed: txn.reviewDeadlineAt ? new Date() >= txn.reviewDeadlineAt : false,
      ...params.overrides,
    };

    const verdict = validateTransition(ctx, params.toState, params.actorRole);
    if (!verdict.ok) {
      throw new StateTransitionError(verdict.reason, verdict.status);
    }

    // Execute state-coupled escrow operation ONLY after transition & guards pass
    let escrowResult: EscrowOpResult | undefined;
    const effectiveAgreedCents =
      params.overrides?.agreedAmountCents ?? txn.agreedAmountCents ?? null;

    if (txn.state === "CREATED" && params.toState === "FUNDED") {
      escrowResult = await escrow.fund({
        transactionId: txn.id,
        clientId: txn.clientId,
        amountCents: txn.maxBudgetCents,
        commissionAcknowledged: ctx.commissionAcknowledged,
        description: `Escrow funded for "${txn.task.title}"`,
        tx: db,
      });
    } else if (txn.state === "NEGOTIATING" && params.toState === "AGREED") {
      if (!effectiveAgreedCents) {
        throw new StateTransitionError("Agreed amount required for escrow reservation.", 400);
      }
      escrowResult = await escrow.reserve({
        transactionId: txn.id,
        agreedAmountCents: effectiveAgreedCents,
        maxBudgetCents: txn.maxBudgetCents,
        description: `Escrow reserved for "${txn.task.title}"`,
        tx: db,
      });
    } else if (txn.state === "APPROVED" && params.toState === "SETTLED") {
      if (!txn.freelancerId || !effectiveAgreedCents) {
        throw new StateTransitionError("Freelancer and agreed amount required to settle.", 400);
      }
      escrowResult = await escrow.settle({
        transactionId: txn.id,
        clientId: txn.clientId,
        freelancerId: txn.freelancerId,
        maxBudgetCents: txn.maxBudgetCents,
        agreedAmountCents: effectiveAgreedCents,
        commissionBps: txn.commissionBps,
        description: `Settlement for "${txn.task.title}"`,
        tx: db,
      });
    } else if (params.toState === "CANCELLED" && isFunded) {
      escrowResult = await escrow.refund({
        transactionId: txn.id,
        clientId: txn.clientId,
        amountCents: txn.maxBudgetCents,
        hasLockedAgreement: ctx.hasLockedAgreement,
        isDisputeResolution: txn.state === "DISPUTED",
        description: `Escrow refund on cancellation for "${txn.task.title}"`,
        tx: db,
      });
    } else if (params.toState === "DISPUTED") {
      escrowResult = await escrow.hold({
        transactionId: txn.id,
        amountCents: effectiveAgreedCents ?? txn.maxBudgetCents,
        reason: params.escrowParams?.disputeHoldReason ?? params.reason,
        tx: db,
      });
    } else if (txn.state === "DISPUTED" && params.toState === "SETTLED") {
      const split = params.escrowParams?.disputeResolutionSplit;
      if (!split || !txn.freelancerId) {
        throw new StateTransitionError(
          "Dispute resolution split and freelancerId required to settle disputed transaction.",
          400
        );
      }
      escrowResult = await escrow.resolveDisputeSplit({
        transactionId: txn.id,
        clientId: txn.clientId,
        freelancerId: txn.freelancerId,
        maxBudgetCents: txn.maxBudgetCents,
        freelancerPayoutCents: split.freelancerPayoutCents,
        clientRefundCents: split.clientRefundCents,
        payCommission: split.payCommission,
        commissionBps: txn.commissionBps,
        description: `Arbitrated settlement for "${txn.task.title}"`,
        tx: db,
      });
    }

    if (escrowResult && !escrowResult.success) {
      throw new StateTransitionError(
        escrowResult.error ?? "Escrow operation failed",
        400
      );
    }

    const breakdownUpdate: Prisma.TransactionUpdateInput =
      escrowResult?.breakdown
        ? {
            savingsCents: escrowResult.breakdown.savingsCents,
            agentCommissionCents: escrowResult.breakdown.agentCommissionCents,
            clientRefundCents: escrowResult.breakdown.clientRefundCents,
            settledAt: new Date(),
          }
        : {};

    const updated = await db.transaction.update({
      where: { id: txn.id },
      data: {
        ...breakdownUpdate,
        ...params.updateData,
        state: params.toState,
      },
    });

    const event = await db.transactionEvent.create({
      data: {
        transactionId: txn.id,
        fromState: txn.state,
        toState: params.toState,
        actorId: params.actorId ?? null,
        actorRole: params.actorRole,
        reason: params.reason,
        metadataJson: {
          ...(params.metadata ?? {}),
          ...(escrowResult
            ? {
                escrowStatus: escrowResult.status,
                escrowTxRef: escrowResult.txRef,
                escrowIsSimulated: escrowResult.isSimulated,
              }
            : {}),
        } as Prisma.InputJsonValue,
      },
    });

    return { transaction: updated, event, escrowResult };
  };

  if (params.tx) {
    return execute(params.tx);
  }
  return prisma.$transaction((tx) => execute(tx));
}
