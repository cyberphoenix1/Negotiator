import { describe, it, expect } from "vitest";
import {
  applyAgentGuardrails,
  buildSafeFallbackDecision,
  type AgentNegotiationContext,
} from "@/modules/agent/negotiator";

function makeCtx(overrides: Partial<AgentNegotiationContext> = {}): AgentNegotiationContext {
  return {
    taskTitle: "Webhook Verifier",
    taskDescription: "Verify signatures",
    category: "SOFTWARE",
    complexity: "MEDIUM",
    deliverables: ["Code", "Report"],
    clientMaxBudgetCents: 100_000, // $1,000.00
    privateNotes: "Prefer quality",
    priorityBias: "BALANCED",
    weights: { quality: 0.5, reliability: 0.3, price: 0.2 },
    freelancerName: "Nina",
    freelancerHeadline: "Full-Stack",
    reputation: {
      qualityScore: 84,
      reliabilityScore: 85,
      priceCompetitivenessScore: 80,
      confidence: "MEDIUM",
      sampleCount: 4,
    },
    recentEvidence: [],
    comparableBenchmarks: [],
    proposedPriceCents: 95_000,
    estimatedDays: 3,
    proposalPitch: "I can do this cleanly.",
    roundNumber: 1,
    maxRounds: 6,
    lastAgentOfferCents: null,
    lastFreelancerOfferCents: 95_000,
    history: [],
    ...overrides,
  };
}

describe("Agent negotiation guardrails & fallback policy", () => {
  it("never allows OFFER or ACCEPT above clientMaxBudgetCents", () => {
    const overOffer = applyAgentGuardrails(
      {
        action: "OFFER",
        priceCents: 150_000,
        publicMessage: "Offering $1,500",
        privateReasoning: "Testing over-budget offer",
      },
      {
        clientMaxBudgetCents: 100_000,
        roundNumber: 1,
        maxRounds: 6,
        lastAgentOfferCents: null,
        lastFreelancerOfferCents: 150_000,
      }
    );
    expect(overOffer.decision.action).toBe("OFFER");
    expect(overOffer.decision.priceCents).toBeLessThanOrEqual(100_000);

    const overAccept = applyAgentGuardrails(
      {
        action: "ACCEPT",
        priceCents: 120_000,
        publicMessage: "Accepted $1,200",
        privateReasoning: "Testing over-budget accept",
      },
      {
        clientMaxBudgetCents: 100_000,
        roundNumber: 2,
        maxRounds: 6,
        lastAgentOfferCents: 65_000,
        lastFreelancerOfferCents: 120_000,
      }
    );
    expect(overAccept.decision.action).toBe("OFFER");
    expect(overAccept.decision.priceCents).toBeLessThanOrEqual(100_000);
  });

  it("enforces WALK_AWAY when roundNumber exceeds maxRounds", () => {
    const res = applyAgentGuardrails(
      {
        action: "OFFER",
        priceCents: 80_000,
        publicMessage: "Counter at $800",
        privateReasoning: "Round 7",
      },
      {
        clientMaxBudgetCents: 100_000,
        roundNumber: 7,
        maxRounds: 6,
        lastAgentOfferCents: 70_000,
        lastFreelancerOfferCents: 90_000,
      }
    );
    expect(res.decision.action).toBe("WALK_AWAY");
    expect(res.decision.priceCents).toBeNull();
  });

  it("redacts accidental max budget leaks from publicMessage", () => {
    const res = applyAgentGuardrails(
      {
        action: "OFFER",
        priceCents: 65_000,
        publicMessage: "Even though our max is $1,000.00, we offer $650.00.",
        privateReasoning: "Budget is $1,000.00",
      },
      {
        clientMaxBudgetCents: 100_000,
        roundNumber: 1,
        maxRounds: 6,
        lastAgentOfferCents: null,
        lastFreelancerOfferCents: 95_000,
      }
    );
    expect(res.decision.publicMessage).not.toContain("$1,000.00");
    expect(res.decision.privateReasoning).toContain("Budget is $1,000.00");
  });

  it("starts opening offers well below max budget (55-70%) in fallback mode", () => {
    const res = buildSafeFallbackDecision(makeCtx());
    expect(res.action).toBe("OFFER");
    expect(res.priceCents).toBeGreaterThanOrEqual(55_000);
    expect(res.priceCents).toBeLessThanOrEqual(70_000);
  });
});
