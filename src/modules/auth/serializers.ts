import type {
  AcceptanceCheck,
  NegotiationMessage,
  Task,
  Transaction,
} from "@prisma/client";

/**
 * Strict allowlist serializer for freelancer-facing task views.
 * NEVER includes maxBudgetCents, privateEvalConfig, savingsCents, or clientRefundCents.
 */
export function serializeTaskForFreelancer(
  task: Task & {
    acceptanceChecks: AcceptanceCheck[];
    transaction?: Pick<
      Transaction,
      "id" | "state" | "agreedAmountCents" | "revisionsUsed" | "reviewDeadlineAt"
    > | null;
    client?: { id: string; name: string } | null;
  }
) {
  return {
    id: task.id,
    title: task.title,
    description: task.description,
    category: task.category,
    complexity: task.complexity,
    deliverables: task.deliverablesJson,
    deadline: task.deadline,
    revisionLimit: task.revisionLimit,
    reviewWindowMinutes: task.reviewWindowMinutes,
    createdAt: task.createdAt,
    clientName: task.client?.name ?? "Client",
    acceptanceChecks: task.acceptanceChecks
      .slice()
      .sort((a, b) => a.orderIndex - b.orderIndex)
      .map((c) => ({
        id: c.id,
        orderIndex: c.orderIndex,
        checkType: c.checkType,
        label: c.label,
        description: c.description,
        configJson: c.configJson,
        required: c.required,
      })),
    transaction: task.transaction
      ? {
        id: task.transaction.id,
        state: task.transaction.state,
        agreedAmountCents: task.transaction.agreedAmountCents,
        revisionsUsed: task.transaction.revisionsUsed,
        reviewDeadlineAt: task.transaction.reviewDeadlineAt,
      }
      : null,
  };
}

/**
 * Strict allowlist serializer for freelancer-facing negotiation messages.
 * NEVER includes privateReasoning.
 */
export function serializeNegotiationMessageForFreelancer(msg: NegotiationMessage) {
  return {
    id: msg.id,
    negotiationId: msg.negotiationId,
    roundNumber: msg.roundNumber,
    senderRole: msg.senderRole,
    action: msg.action,
    offerPriceCents: msg.offerPriceCents,
    publicMessage: msg.publicMessage,
    createdAt: msg.createdAt,
  };
}
