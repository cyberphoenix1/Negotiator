import { GoogleGenAI } from "@google/genai";
import { z } from "zod";
import { assertPositiveCents, formatCents } from "@/modules/escrow/money";

export const AGENT_ACTIONS = [
  "OFFER",
  "ACCEPT",
  "REJECT",
  "ASK_JUSTIFICATION",
  "WALK_AWAY",
] as const;

export const agentTurnOutputSchema = z.object({
  action: z.enum(AGENT_ACTIONS),
  priceCents: z.number().int().positive().nullable().optional(),
  publicMessage: z.string().min(5).max(1500),
  privateReasoning: z.string().min(5).max(2000),
});

export type AgentTurnOutput = z.infer<typeof agentTurnOutputSchema>;

export interface ComparablePriceBenchmark {
  title: string;
  complexity: string;
  agreedAmountCents: number;
  maxBudgetCents: number;
}

export interface AgentNegotiationContext {
  taskTitle: string;
  taskDescription: string;
  category: string;
  complexity: string;
  deliverables: string[];
  clientMaxBudgetCents: number;
  privateNotes: string;
  priorityBias: string;
  weights: { quality: number; reliability: number; price: number };
  freelancerName: string;
  freelancerHeadline: string;
  reputation: {
    qualityScore: number;
    reliabilityScore: number;
    priceCompetitivenessScore: number;
    confidence: string;
    sampleCount: number;
  } | null;
  recentEvidence: Array<{ scoreAxis: string; delta: number; reason: string }>;
  comparableBenchmarks: ComparablePriceBenchmark[];
  proposedPriceCents: number;
  estimatedDays: number;
  proposalPitch: string;
  roundNumber: number;
  maxRounds: number;
  lastAgentOfferCents: number | null;
  lastFreelancerOfferCents: number;
  history: Array<{
    roundNumber: number;
    senderRole: string;
    action: string;
    offerPriceCents: number | null;
    publicMessage: string;
  }>;
}

export interface GuardedAgentDecision {
  decision: AgentTurnOutput;
  guardrailNotes: string[];
  usedFallback: boolean;
  modelUsed: string;
}

/**
 * Pure guardrail enforcer — enforces hard code invariants on any LLM or fallback decision:
 * 1. Never OFFER or ACCEPT above clientMaxBudgetCents
 * 2. Positive integer cents only
 * 3. Enforce maxRounds limit
 * 4. Redact accidental max-budget leaks from publicMessage
 */
export function applyAgentGuardrails(
  raw: AgentTurnOutput,
  ctx: {
    clientMaxBudgetCents: number;
    roundNumber: number;
    maxRounds: number;
    lastAgentOfferCents: number | null;
    lastFreelancerOfferCents: number;
  }
): { decision: AgentTurnOutput; guardrailNotes: string[] } {
  const notes: string[] = [];
  let action = raw.action;
  let priceCents = raw.priceCents ?? null;
  let publicMessage = raw.publicMessage.trim();
  let privateReasoning = raw.privateReasoning.trim();

  // 1. Round limit enforcement
  if (ctx.roundNumber > ctx.maxRounds) {
    action = "WALK_AWAY";
    priceCents = null;
    notes.push(`Enforced WALK_AWAY: exceeded maxRounds (${ctx.maxRounds}).`);
  }

  // 2. Validate priceCents for OFFER / ACCEPT
  if (action === "ACCEPT") {
    const targetPrice = priceCents ?? ctx.lastFreelancerOfferCents;
    if (!Number.isInteger(targetPrice) || targetPrice <= 0) {
      action = "OFFER";
      priceCents = Math.round(ctx.clientMaxBudgetCents * 0.65);
      notes.push("Converted invalid ACCEPT price to bounded OFFER.");
    } else if (targetPrice > ctx.clientMaxBudgetCents) {
      // NEVER accept above client max budget! Counter at <= maxBudget instead.
      action = "OFFER";
      priceCents = Math.min(
        ctx.clientMaxBudgetCents,
        ctx.lastAgentOfferCents
          ? Math.max(ctx.lastAgentOfferCents, Math.round(ctx.clientMaxBudgetCents * 0.85))
          : Math.round(ctx.clientMaxBudgetCents * 0.75)
      );
      notes.push(
        `Blocked ACCEPT at ${targetPrice} cents (> max budget ${ctx.clientMaxBudgetCents}); countered at ${priceCents} cents.`
      );
    } else {
      priceCents = targetPrice;
    }
  } else if (action === "OFFER") {
    if (priceCents === null || !Number.isInteger(priceCents) || priceCents <= 0) {
      priceCents =
        ctx.lastAgentOfferCents ?? Math.round(ctx.clientMaxBudgetCents * 0.62);
      notes.push(`Replaced non-positive OFFER price with ${priceCents} cents.`);
    }
    if (priceCents > ctx.clientMaxBudgetCents) {
      priceCents = ctx.clientMaxBudgetCents;
      notes.push(`Clamped OFFER price to clientMaxBudgetCents (${ctx.clientMaxBudgetCents}).`);
    }
    assertPositiveCents(priceCents, "guarded OFFER priceCents");
  } else {
    priceCents = null;
  }

  // 3. Prevent leaking exact maxBudgetCents in publicMessage
  const maxDollarsExact = (ctx.clientMaxBudgetCents / 100).toFixed(0);
  const maxDollarsFormatted = formatCents(ctx.clientMaxBudgetCents);
  if (
    priceCents !== ctx.clientMaxBudgetCents &&
    (publicMessage.includes(maxDollarsFormatted) ||
      new RegExp(`\\$\\s*${maxDollarsExact}\\b`).test(publicMessage))
  ) {
    publicMessage = publicMessage
      .replaceAll(maxDollarsFormatted, "[our target range]")
      .replace(new RegExp(`\\$\\s*${maxDollarsExact}\\b`, "g"), "[our target range]");
    notes.push("Redacted potential max budget figure from publicMessage.");
  }

  if (notes.length > 0) {
    privateReasoning = `${privateReasoning} [Guardrails: ${notes.join(" ")}]`;
  }

  return {
    decision: {
      action,
      priceCents,
      publicMessage,
      privateReasoning,
    },
    guardrailNotes: notes,
  };
}

/**
 * Deterministic safe fallback if Gemini API key is missing, rate-limited, or returns invalid JSON.
 */
export function buildSafeFallbackDecision(ctx: AgentNegotiationContext): AgentTurnOutput {
  const quality = ctx.reputation?.qualityScore ?? 70;
  const reliability = ctx.reputation?.reliabilityScore ?? 70;
  const isUnverified = !ctx.reputation || ctx.reputation.confidence === "UNVERIFIED";

  // Target ceiling based on quality/reliability, never exceeding max budget
  const targetRatio = isUnverified
    ? 0.68
    : quality >= 90 && reliability >= 90
      ? 0.88
      : reliability < 60
        ? 0.62
        : 0.78;
  const targetCeilingCents = Math.min(
    ctx.clientMaxBudgetCents,
    Math.round(ctx.clientMaxBudgetCents * targetRatio)
  );

  // Round 1 opening offer: 55-70% of max budget based on complexity & reputation
  if (ctx.roundNumber === 1) {
    const openRatio =
      ctx.complexity === "HIGH" ? 0.66 : ctx.complexity === "LOW" ? 0.57 : 0.62;
    const openingCents = Math.min(
      ctx.lastFreelancerOfferCents,
      Math.max(100, Math.round(ctx.clientMaxBudgetCents * openRatio))
    );

    if (ctx.lastFreelancerOfferCents <= openingCents) {
      return {
        action: "ACCEPT",
        priceCents: ctx.lastFreelancerOfferCents,
        publicMessage: `Thank you for your proposal, ${ctx.freelancerName}. Your quote of ${formatCents(
          ctx.lastFreelancerOfferCents
        )} aligns well with the scope and deterministic checks. We accept and can lock the agreement now.`,
        privateReasoning: `Freelancer quote (${formatCents(
          ctx.lastFreelancerOfferCents
        )}) is already at or below opening target (${formatCents(openingCents)}). Accepting immediately.`,
      };
    }

    return {
      action: "OFFER",
      priceCents: openingCents,
      publicMessage: `Thank you for your proposal, ${ctx.freelancerName}. Based on comparable ${ctx.category.toLowerCase()} engagements and the defined acceptance checks, we would like to open with an offer of ${formatCents(
        openingCents
      )}.`,
      privateReasoning: `Opening round ${ctx.roundNumber} at ${(openRatio * 100).toFixed(
        0
      )}% of budget (${formatCents(openingCents)}). Freelancer quality=${quality}, reliability=${reliability}, confidence=${ctx.reputation?.confidence ?? "UNVERIFIED"
        }.`,
    };
  }

  // Subsequent rounds: accept if within target ceiling, else counter or walk away at maxRounds
  if (ctx.lastFreelancerOfferCents <= targetCeilingCents) {
    return {
      action: "ACCEPT",
      priceCents: ctx.lastFreelancerOfferCents,
      publicMessage: `Your counter of ${formatCents(
        ctx.lastFreelancerOfferCents
      )} works for us given your scope commitment. Let's lock the agreement.`,
      privateReasoning: `Freelancer counter (${formatCents(
        ctx.lastFreelancerOfferCents
      )}) is within quality-adjusted target ceiling (${formatCents(targetCeilingCents)}).`,
    };
  }

  if (ctx.roundNumber >= ctx.maxRounds) {
    return {
      action: "WALK_AWAY",
      priceCents: null,
      publicMessage: `We appreciate your time, ${ctx.freelancerName}, but we cannot bridge the gap within our procurement parameters. We are concluding this negotiation.`,
      privateReasoning: `Reached round ${ctx.roundNumber}/${ctx.maxRounds} with freelancer still at ${formatCents(
        ctx.lastFreelancerOfferCents
      )} above ceiling ${formatCents(targetCeilingCents)}. Walking away.`,
    };
  }

  const prevOffer = ctx.lastAgentOfferCents ?? Math.round(ctx.clientMaxBudgetCents * 0.62);
  const stepUp = Math.max(
    prevOffer,
    Math.min(
      targetCeilingCents,
      Math.round((prevOffer + Math.min(ctx.lastFreelancerOfferCents, targetCeilingCents)) / 2)
    )
  );

  return {
    action: "OFFER",
    priceCents: stepUp,
    publicMessage: `We value your expertise and would like to meet closer at ${formatCents(
      stepUp
    )} for delivering all contractual acceptance checks on schedule.`,
    privateReasoning: `Holding/stepping up offer from ${formatCents(prevOffer)} to ${formatCents(
      stepUp
    )} against ceiling ${formatCents(targetCeilingCents)}.`,
  };
}

function buildAgentPrompt(ctx: AgentNegotiationContext, retryHint?: string): string {
  return `You are BidPilot, an autonomous AI procurement negotiator acting on behalf of a client.
Your goal is SUCCESSFUL PROCUREMENT AT A FAIR PRICE — NOT lowest price at all costs.
Weigh the freelancer's QualityScore, ReliabilityScore, Confidence level, and PriceCompetitivenessScore alongside price savings.
Note: An UNVERIFIED freelancer is simply new (0 completed transactions), NOT low-quality.
NEVER reveal the client's maxBudgetCents or privateNotes to the freelancer in publicMessage.
NEVER offer or accept above clientMaxBudgetCents (${ctx.clientMaxBudgetCents} cents = ${formatCents(
    ctx.clientMaxBudgetCents
  )}).
For opening offers (round 1), typically start well below max budget (around 55%-70% of max budget) reasoned from complexity, comparable benchmarks, and reputation, UNLESS the freelancer already quoted below that.
If roundNumber >= maxRounds (${ctx.maxRounds}), you should ACCEPT if fair & within budget, or WALK_AWAY.

CONTEXT (JSON):
${JSON.stringify(ctx, null, 2)}

${retryHint ? `PREVIOUS OUTPUT WAS INVALID: ${retryHint}\n` : ""}
Respond ONLY with valid JSON matching this exact schema:
{
  "action": "OFFER" | "ACCEPT" | "REJECT" | "ASK_JUSTIFICATION" | "WALK_AWAY",
  "priceCents": <positive integer in cents if action is OFFER or ACCEPT, otherwise null>,
  "publicMessage": "<professional message to the freelancer, never mentioning client max budget>",
  "privateReasoning": "<concise internal explanation for the client activity log>"
}`;
}

/**
 * Runs one autonomous Gemini negotiation turn, validates strict JSON via Zod,
 * retries on invalid output, falls back safely if needed, and applies hardcoded guardrails.
 */
export async function runGeminiNegotiationTurn(
  ctx: AgentNegotiationContext
): Promise<GuardedAgentDecision> {
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  const modelName = process.env.GEMINI_MODEL?.trim() || "gemini-2.5-flash";

  if (!apiKey) {
    const fallback = buildSafeFallbackDecision(ctx);
    const { decision, guardrailNotes } = applyAgentGuardrails(fallback, ctx);
    return {
      decision,
      guardrailNotes: [
        "GEMINI_API_KEY not configured; used deterministic fallback policy.",
        ...guardrailNotes,
      ],
      usedFallback: true,
      modelUsed: "deterministic-fallback",
    };
  }

  const ai = new GoogleGenAI({ apiKey });
  let retryHint: string | undefined;

  for (let attempt = 1; attempt <= 2; attempt++) {
    try {
      const response = await ai.models.generateContent({
        model: modelName,
        contents: buildAgentPrompt(ctx, retryHint),
        config: {
          responseMimeType: "application/json",
          temperature: 0.3,
        },
      });

      const text = response.text?.trim() ?? "";
      const rawJson = JSON.parse(text);
      const parsed = agentTurnOutputSchema.safeParse(rawJson);

      if (!parsed.success) {
        retryHint = parsed.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`).join("; ");
        continue;
      }

      if (
        (parsed.data.action === "OFFER" || parsed.data.action === "ACCEPT") &&
        (!parsed.data.priceCents || parsed.data.priceCents <= 0)
      ) {
        retryHint = "priceCents must be a positive integer for OFFER or ACCEPT.";
        continue;
      }

      const { decision, guardrailNotes } = applyAgentGuardrails(parsed.data, ctx);
      return {
        decision,
        guardrailNotes,
        usedFallback: false,
        modelUsed: modelName,
      };
    } catch (err) {
      retryHint = err instanceof Error ? err.message : "Failed to parse Gemini JSON output";
    }
  }

  const fallback = buildSafeFallbackDecision(ctx);
  const { decision, guardrailNotes } = applyAgentGuardrails(fallback, ctx);
  return {
    decision,
    guardrailNotes: [
      `Gemini output failed validation after retries (${retryHint ?? "unknown"}); used safe fallback.`,
      ...guardrailNotes,
    ],
    usedFallback: true,
    modelUsed: `${modelName} -> safe-fallback`,
  };
}
