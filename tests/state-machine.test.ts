import { describe, it, expect } from "vitest";
import {
  validateTransition,
  type TransitionGuardContext,
} from "@/modules/state-machine/transitions";

function makeCtx(overrides: Partial<TransitionGuardContext> = {}): TransitionGuardContext {
  return {
    currentState: "CREATED",
    maxBudgetCents: 100_000,
    agreedAmountCents: null,
    commissionAcknowledged: true,
    isFunded: false,
    hasActiveProposal: false,
    hasLockedAgreement: false,
    hasDelivery: false,
    hasEvaluation: false,
    revisionsUsed: 0,
    revisionLimit: 2,
    hasCitedRequirement: true,
    hasDispute: false,
    disputeResolved: false,
    reviewDeadlinePassed: false,
    ...overrides,
  };
}

describe("Transaction state machine transitions & guards", () => {
  it("allows valid happy-path procurement lifecycle transitions", () => {
    expect(
      validateTransition(makeCtx({ currentState: "CREATED" }), "FUNDED", "CLIENT").ok
    ).toBe(true);

    expect(
      validateTransition(makeCtx({ currentState: "FUNDED", isFunded: true }), "PUBLISHED", "CLIENT")
        .ok
    ).toBe(true);

    expect(
      validateTransition(
        makeCtx({ currentState: "PUBLISHED", isFunded: true, hasActiveProposal: true }),
        "NEGOTIATING",
        "AGENT"
      ).ok
    ).toBe(true);

    expect(
      validateTransition(
        makeCtx({
          currentState: "NEGOTIATING",
          isFunded: true,
          agreedAmountCents: 75_000,
          hasLockedAgreement: true,
        }),
        "AGREED",
        "FREELANCER"
      ).ok
    ).toBe(true);

    expect(
      validateTransition(
        makeCtx({ currentState: "AGREED", hasLockedAgreement: true }),
        "IN_PROGRESS",
        "SYSTEM"
      ).ok
    ).toBe(true);

    expect(
      validateTransition(
        makeCtx({ currentState: "IN_PROGRESS", hasDelivery: true }),
        "SUBMITTED",
        "FREELANCER"
      ).ok
    ).toBe(true);

    expect(
      validateTransition(
        makeCtx({ currentState: "SUBMITTED", hasDelivery: true }),
        "EVALUATING",
        "SYSTEM"
      ).ok
    ).toBe(true);

    expect(
      validateTransition(
        makeCtx({ currentState: "EVALUATING", hasEvaluation: true }),
        "AWAITING_CLIENT_REVIEW",
        "SYSTEM"
      ).ok
    ).toBe(true);

    expect(
      validateTransition(
        makeCtx({ currentState: "AWAITING_CLIENT_REVIEW", hasEvaluation: true }),
        "APPROVED",
        "CLIENT"
      ).ok
    ).toBe(true);

    expect(
      validateTransition(
        makeCtx({
          currentState: "APPROVED",
          hasLockedAgreement: true,
          agreedAmountCents: 75_000,
        }),
        "SETTLED",
        "SYSTEM"
      ).ok
    ).toBe(true);
  });

  it("blocks publishing unless funded and commission acknowledged", () => {
    const skipFund = validateTransition(
      makeCtx({ currentState: "CREATED", isFunded: false }),
      "PUBLISHED",
      "CLIENT"
    );
    expect(skipFund.ok).toBe(false);

    const notFundedGuard = validateTransition(
      makeCtx({ currentState: "FUNDED", isFunded: false }),
      "PUBLISHED",
      "CLIENT"
    );
    expect(notFundedGuard.ok).toBe(false);

    const noAck = validateTransition(
      makeCtx({ currentState: "CREATED", commissionAcknowledged: false }),
      "FUNDED",
      "CLIENT"
    );
    expect(noAck.ok).toBe(false);
  });

  it("blocks settling unless approved", () => {
    expect(
      validateTransition(
        makeCtx({ currentState: "SUBMITTED", hasLockedAgreement: true, agreedAmountCents: 70_000 }),
        "SETTLED",
        "CLIENT"
      ).ok
    ).toBe(false);

    expect(
      validateTransition(
        makeCtx({
          currentState: "AWAITING_CLIENT_REVIEW",
          hasLockedAgreement: true,
          agreedAmountCents: 70_000,
        }),
        "SETTLED",
        "CLIENT"
      ).ok
    ).toBe(false);
  });

  it("prevents client from cancelling/withdrawing after agreement is locked", () => {
    expect(
      validateTransition(
        makeCtx({ currentState: "AGREED", hasLockedAgreement: true }),
        "CANCELLED",
        "CLIENT"
      ).ok
    ).toBe(false);

    expect(
      validateTransition(
        makeCtx({ currentState: "IN_PROGRESS", hasLockedAgreement: true }),
        "CANCELLED",
        "CLIENT"
      ).ok
    ).toBe(false);
  });

  it("allows returning NEGOTIATING -> PUBLISHED if negotiation fails before agreement", () => {
    expect(
      validateTransition(
        makeCtx({ currentState: "NEGOTIATING", hasLockedAgreement: false }),
        "PUBLISHED",
        "AGENT"
      ).ok
    ).toBe(true);
  });

  it("enforces role permissions and revision/citation guards", () => {
    const freelancerApprove = validateTransition(
      makeCtx({ currentState: "AWAITING_CLIENT_REVIEW", hasEvaluation: true }),
      "APPROVED",
      "FREELANCER"
    );
    expect(freelancerApprove.ok).toBe(false);
    if (!freelancerApprove.ok) expect(freelancerApprove.status).toBe(403);

    const noCitationRevision = validateTransition(
      makeCtx({
        currentState: "AWAITING_CLIENT_REVIEW",
        hasCitedRequirement: false,
        revisionsUsed: 0,
        revisionLimit: 2,
      }),
      "REVISION_REQUESTED",
      "CLIENT"
    );
    expect(noCitationRevision.ok).toBe(false);

    const overRevisionLimit = validateTransition(
      makeCtx({
        currentState: "AWAITING_CLIENT_REVIEW",
        hasCitedRequirement: true,
        revisionsUsed: 2,
        revisionLimit: 2,
      }),
      "REVISION_REQUESTED",
      "CLIENT"
    );
    expect(overRevisionLimit.ok).toBe(false);
  });

  it("guards SYSTEM auto-approve until review window has passed", () => {
    expect(
      validateTransition(
        makeCtx({
          currentState: "AWAITING_CLIENT_REVIEW",
          hasEvaluation: true,
          reviewDeadlinePassed: false,
        }),
        "APPROVED",
        "SYSTEM"
      ).ok
    ).toBe(false);

    expect(
      validateTransition(
        makeCtx({
          currentState: "AWAITING_CLIENT_REVIEW",
          hasEvaluation: true,
          reviewDeadlinePassed: true,
        }),
        "APPROVED",
        "SYSTEM"
      ).ok
    ).toBe(true);
  });

  it("restricts DISPUTED resolutions to ADMIN with resolved dispute", () => {
    expect(
      validateTransition(
        makeCtx({ currentState: "DISPUTED", disputeResolved: true }),
        "SETTLED",
        "CLIENT"
      ).ok
    ).toBe(false);

    expect(
      validateTransition(
        makeCtx({ currentState: "DISPUTED", disputeResolved: false }),
        "SETTLED",
        "ADMIN"
      ).ok
    ).toBe(false);

    expect(
      validateTransition(
        makeCtx({ currentState: "DISPUTED", disputeResolved: true }),
        "SETTLED",
        "ADMIN"
      ).ok
    ).toBe(true);
  });
});
