import { NextResponse } from "next/server";
import { z } from "zod";
import { handleApiError, requireApiSession } from "@/modules/auth/guards";
import { serializeNegotiationMessageForFreelancer } from "@/modules/auth/serializers";
import { processFreelancerTurn } from "@/modules/agent/orchestrator";

const respondSchema = z.object({
  action: z.enum(["ACCEPT", "REJECT", "COUNTER"]),
  priceCents: z.number().int().positive().max(100_000_000).optional(),
  message: z.string().max(1500).default(""),
});

export async function POST(
  req: Request,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const session = await requireApiSession(["FREELANCER"]);
    const { id } = await context.params;
    const body = await req.json();
    const parsed = respondSchema.safeParse(body);

    if (!parsed.success) {
      return NextResponse.json(
        { error: "Invalid response payload", details: parsed.error.flatten() },
        { status: 400 }
      );
    }

    if (parsed.data.action === "COUNTER" && !parsed.data.priceCents) {
      return NextResponse.json(
        { error: "Counter offer requires a positive priceCents." },
        { status: 400 }
      );
    }

    const updated = await processFreelancerTurn({
      negotiationId: id,
      freelancerId: session.userId,
      action: parsed.data.action,
      priceCents: parsed.data.priceCents,
      message:
        parsed.data.message ||
        (parsed.data.action === "ACCEPT"
          ? "Accepted offer."
          : parsed.data.action === "REJECT"
          ? "Declined offer."
          : "Counter offer."),
    });

    // Strictly sanitize messages for freelancer response (never expose privateReasoning)
    return NextResponse.json({
      negotiation: {
        id: updated.id,
        status: updated.status,
        roundCount: updated.roundCount,
        maxRounds: updated.maxRounds,
        currentOfferCents: updated.currentOfferCents,
        messages: updated.messages.map(serializeNegotiationMessageForFreelancer),
      },
    });
  } catch (error) {
    if (error instanceof Error && error.message.startsWith("Forbidden")) {
      return NextResponse.json({ error: error.message }, { status: 403 });
    }
    if (error instanceof Error && !error.message.includes("prisma")) {
      return NextResponse.json({ error: error.message }, { status: 400 });
    }
    return handleApiError(error);
  }
}
