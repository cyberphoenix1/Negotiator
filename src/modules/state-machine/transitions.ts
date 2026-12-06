import { TransactionState } from "@prisma/client";

export type StateActorRole = "CLIENT" | "FREELANCER" | "ADMIN" | "AGENT" | "SYSTEM";

export interface TransitionGuardContext {
  currentState: TransactionState;
  maxBudgetCents: number;
  agreedAmountCents: number | null;
  commissionAcknowledged: boolean;
  isFunded: boolean;
  hasActiveProposal: boolean;
  hasLockedAgreement: boolean;
  hasDelivery: boolean;
  hasEvaluation: boolean;
  revisionsUsed: number;
  revisionLimit: number;
  hasCitedRequirement?: boolean;
  hasDispute?: boolean;
  disputeResolved?: boolean;
  reviewDeadlinePassed?: boolean;
}

export interface TransitionRule {
  from: TransactionState;
  to: TransactionState;
  allowedRoles: StateActorRole[];
  guardDescription: string;
  guard: (ctx: TransitionGuardContext) => { ok: boolean; reason?: string };
}

export const ALLOWED_TRANSITIONS: TransitionRule[] = [
  {
    from: "CREATED",
    to: "FUNDED",
    allowedRoles: ["CLIENT"],
    guardDescription: "Commission must be acknowledged and max budget must be positive.",
    guard: (ctx) => {
      if (!ctx.commissionAcknowledged) {
        return { ok: false, reason: "Commission terms must be acknowledged before funding." };
      }
      if (ctx.maxBudgetCents <= 0) {
        return { ok: false, reason: "Max budget must be positive." };
      }
      return { ok: true };
    },
  },
  {
    from: "CREATED",
    to: "CANCELLED",
    allowedRoles: ["CLIENT", "ADMIN"],
    guardDescription: "Unfunded task can be cancelled by client or admin.",
    guard: () => ({ ok: true }),
  },
  {
    from: "FUNDED",
    to: "PUBLISHED",
    allowedRoles: ["CLIENT", "AGENT"],
    guardDescription: "Task must be funded and commission acknowledged before publishing.",
    guard: (ctx) => {
      if (!ctx.isFunded) {
        return { ok: false, reason: "Cannot publish unless simulated escrow is funded." };
      }
      if (!ctx.commissionAcknowledged) {
        return { ok: false, reason: "Cannot publish unless commission is acknowledged." };
      }
      return { ok: true };
    },
  },
  {
    from: "FUNDED",
    to: "CANCELLED",
    allowedRoles: ["CLIENT", "ADMIN"],
    guardDescription: "Funded task without locked agreement can be cancelled.",
    guard: (ctx) =>
      ctx.hasLockedAgreement
        ? { ok: false, reason: "Cannot cancel after agreement is locked." }
        : { ok: true },
  },
  {
    from: "PUBLISHED",
    to: "NEGOTIATING",
    allowedRoles: ["AGENT", "CLIENT"],
    guardDescription: "Must be funded and have an active proposal to negotiate.",
    guard: (ctx) => {
      if (!ctx.isFunded) {
        return { ok: false, reason: "Task must be funded before negotiating." };
      }
      if (!ctx.hasActiveProposal) {
        return { ok: false, reason: "An active proposal is required to enter negotiation." };
      }
      return { ok: true };
    },
  },
  {
    from: "PUBLISHED",
    to: "CANCELLED",
    allowedRoles: ["CLIENT", "ADMIN"],
    guardDescription: "Published task without locked agreement can be cancelled.",
    guard: (ctx) =>
      ctx.hasLockedAgreement
        ? { ok: false, reason: "Cannot cancel after agreement is locked." }
        : { ok: true },
  },
  {
    from: "NEGOTIATING",
    to: "PUBLISHED",
    allowedRoles: ["AGENT", "FREELANCER", "SYSTEM"],
    guardDescription: "Return to PUBLISHED when a negotiation ends without agreement.",
    guard: (ctx) =>
      ctx.hasLockedAgreement
        ? { ok: false, reason: "Cannot return to PUBLISHED after agreement is locked." }
        : { ok: true },
  },
  {
    from: "NEGOTIATING",
    to: "AGREED",
    allowedRoles: ["AGENT", "FREELANCER", "SYSTEM"],
    guardDescription:
      "Requires valid agreed amount within max budget and a locked agreement hash.",
    guard: (ctx) => {
      if (!ctx.agreedAmountCents || ctx.agreedAmountCents <= 0) {
        return { ok: false, reason: "Agreed amount must be a positive integer in cents." };
      }
      if (ctx.agreedAmountCents > ctx.maxBudgetCents) {
        return { ok: false, reason: "Agreed amount cannot exceed client max budget." };
      }
      if (!ctx.hasLockedAgreement) {
        return { ok: false, reason: "Agreement record must be locked before entering AGREED." };
      }
      return { ok: true };
    },
  },
  {
    from: "NEGOTIATING",
    to: "CANCELLED",
    allowedRoles: ["CLIENT", "ADMIN"],
    guardDescription: "Can cancel during negotiation only before agreement is locked.",
    guard: (ctx) =>
      ctx.hasLockedAgreement
        ? { ok: false, reason: "Cannot cancel once agreement is locked." }
        : { ok: true },
  },
  {
    from: "AGREED",
    to: "IN_PROGRESS",
    allowedRoles: ["AGENT", "FREELANCER", "SYSTEM"],
    guardDescription: "Agreement must be locked to begin work.",
    guard: (ctx) =>
      ctx.hasLockedAgreement
        ? { ok: true }
        : { ok: false, reason: "Locked agreement is required before IN_PROGRESS." },
  },
  {
    from: "IN_PROGRESS",
    to: "SUBMITTED",
    allowedRoles: ["FREELANCER"],
    guardDescription: "Requires a submitted delivery.",
    guard: (ctx) =>
      ctx.hasDelivery
        ? { ok: true }
        : { ok: false, reason: "Delivery artifact or text is required to mark SUBMITTED." },
  },
  {
    from: "IN_PROGRESS",
    to: "DISPUTED",
    allowedRoles: ["CLIENT", "FREELANCER"],
    guardDescription: "Requires a formal dispute record.",
    guard: (ctx) =>
      ctx.hasDispute ? { ok: true } : { ok: false, reason: "Dispute record is required." },
  },
  {
    from: "SUBMITTED",
    to: "EVALUATING",
    allowedRoles: ["AGENT", "SYSTEM"],
    guardDescription: "Delivery must exist before deterministic evaluation begins.",
    guard: (ctx) =>
      ctx.hasDelivery ? { ok: true } : { ok: false, reason: "No delivery found to evaluate." },
  },
  {
    from: "EVALUATING",
    to: "AWAITING_CLIENT_REVIEW",
    allowedRoles: ["AGENT", "SYSTEM"],
    guardDescription: "Deterministic evaluation report must exist before client review.",
    guard: (ctx) =>
      ctx.hasEvaluation
        ? { ok: true }
        : { ok: false, reason: "Evaluation report must be generated first." },
  },
  {
    from: "AWAITING_CLIENT_REVIEW",
    to: "APPROVED",
    allowedRoles: ["CLIENT", "SYSTEM"],
    guardDescription:
      "Evaluation must exist; SYSTEM may only approve after the review window has expired.",
    guard: (ctx) => {
      if (!ctx.hasEvaluation) {
        return { ok: false, reason: "Cannot approve without an evaluation report." };
      }
      return { ok: true };
    },
  },
  {
    from: "AWAITING_CLIENT_REVIEW",
    to: "REVISION_REQUESTED",
    allowedRoles: ["CLIENT"],
    guardDescription:
      "Must be within revision limit and cite an agreed requirement or failed check.",
    guard: (ctx) => {
      if (ctx.revisionsUsed >= ctx.revisionLimit) {
        return {
          ok: false,
          reason: `Revision limit (${ctx.revisionLimit}) reached; raise a dispute instead.`,
        };
      }
      if (!ctx.hasCitedRequirement) {
        return {
          ok: false,
          reason: "Client must cite a failed check or agreed requirement to request a revision.",
        };
      }
      return { ok: true };
    },
  },
  {
    from: "AWAITING_CLIENT_REVIEW",
    to: "DISPUTED",
    allowedRoles: ["CLIENT", "FREELANCER"],
    guardDescription: "Requires a dispute record citing an agreed requirement.",
    guard: (ctx) => {
      if (!ctx.hasDispute) {
        return { ok: false, reason: "Dispute record is required." };
      }
      if (!ctx.hasCitedRequirement) {
        return { ok: false, reason: "Dispute must cite an agreed requirement or failed check." };
      }
      return { ok: true };
    },
  },
  {
    from: "REVISION_REQUESTED",
    to: "SUBMITTED",
    allowedRoles: ["FREELANCER"],
    guardDescription: "Freelancer submits revised delivery.",
    guard: (ctx) =>
      ctx.hasDelivery
        ? { ok: true }
        : { ok: false, reason: "Revised delivery content is required." },
  },
  {
    from: "REVISION_REQUESTED",
    to: "DISPUTED",
    allowedRoles: ["CLIENT", "FREELANCER"],
    guardDescription: "Escalates active revision cycle to Admin arbitration.",
    guard: (ctx) =>
      ctx.hasDispute ? { ok: true } : { ok: false, reason: "Dispute record is required." },
  },
  {
    from: "APPROVED",
    to: "SETTLED",
    allowedRoles: ["CLIENT", "AGENT", "SYSTEM", "ADMIN"],
    guardDescription: "Only approved transactions with locked agreement and valid price can settle.",
    guard: (ctx) => {
      if (!ctx.hasLockedAgreement) {
        return { ok: false, reason: "Locked agreement required to settle." };
      }
      if (!ctx.agreedAmountCents || ctx.agreedAmountCents <= 0 || ctx.agreedAmountCents > ctx.maxBudgetCents) {
        return { ok: false, reason: "Invalid agreed amount for settlement." };
      }
      return { ok: true };
    },
  },
  {
    from: "DISPUTED",
    to: "APPROVED",
    allowedRoles: ["ADMIN"],
    guardDescription: "Admin arbitration resolves dispute in favor of freelancer.",
    guard: (ctx) =>
      ctx.disputeResolved
        ? { ok: true }
        : { ok: false, reason: "Admin dispute resolution decision is required." },
  },
  {
    from: "DISPUTED",
    to: "REVISION_REQUESTED",
    allowedRoles: ["ADMIN"],
    guardDescription: "Admin arbitration orders a targeted revision.",
    guard: (ctx) =>
      ctx.disputeResolved
        ? { ok: true }
        : { ok: false, reason: "Admin dispute resolution decision is required." },
  },
  {
    from: "DISPUTED",
    to: "SETTLED",
    allowedRoles: ["ADMIN"],
    guardDescription: "Admin arbitration settles split or full payout.",
    guard: (ctx) =>
      ctx.disputeResolved
        ? { ok: true }
        : { ok: false, reason: "Admin dispute resolution decision is required." },
  },
  {
    from: "DISPUTED",
    to: "CANCELLED",
    allowedRoles: ["ADMIN"],
    guardDescription: "Admin arbitration cancels transaction and refunds client.",
    guard: (ctx) =>
      ctx.disputeResolved
        ? { ok: true }
        : { ok: false, reason: "Admin dispute resolution decision is required." },
  },
];

export class StateTransitionError extends Error {
  status: number;
  constructor(message: string, status = 400) {
    super(message);
    this.name = "StateTransitionError";
    this.status = status;
  }
}

/**
 * Validates whether transitioning `ctx.currentState -> toState` by `actorRole`
 * is permitted by the transition table and guard conditions.
 */
export function validateTransition(
  ctx: TransitionGuardContext,
  toState: TransactionState,
  actorRole: StateActorRole,
  options?: { isAutoApprove?: boolean }
): { ok: true; rule: TransitionRule } | { ok: false; reason: string; status: number } {
  const rule = ALLOWED_TRANSITIONS.find(
    (r) => r.from === ctx.currentState && r.to === toState
  );
  if (!rule) {
    return {
      ok: false,
      reason: `Transition from ${ctx.currentState} to ${toState} is not allowed.`,
      status: 400,
    };
  }

  if (!rule.allowedRoles.includes(actorRole)) {
    return {
      ok: false,
      reason: `Role ${actorRole} is not permitted to transition ${ctx.currentState} -> ${toState}.`,
      status: 403,
    };
  }

  // Extra guard for SYSTEM auto-approve in AWAITING_CLIENT_REVIEW -> APPROVED
  if (
    ctx.currentState === "AWAITING_CLIENT_REVIEW" &&
    toState === "APPROVED" &&
    actorRole === "SYSTEM" &&
    !ctx.reviewDeadlinePassed &&
    !options?.isAutoApprove
  ) {
    return {
      ok: false,
      reason: "SYSTEM cannot auto-approve before the client review window has expired.",
      status: 400,
    };
  }

  const guardResult = rule.guard(ctx);
  if (!guardResult.ok) {
    return {
      ok: false,
      reason: guardResult.reason ?? "Transition guard condition failed.",
      status: 400,
    };
  }

  return { ok: true, rule };
}
