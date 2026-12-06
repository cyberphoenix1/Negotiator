import { prisma } from "@/lib/db";
import { requireApiSession } from "@/modules/auth/guards";
import { serializeNegotiationMessageForFreelancer } from "@/modules/auth/serializers";

export const dynamic = "force-dynamic";

export async function GET(
  req: Request,
  context: { params: Promise<{ id: string }> }
) {
  let session;
  try {
    session = await requireApiSession();
  } catch {
    return new Response(JSON.stringify({ error: "Unauthorized" }), { status: 401 });
  }

  const { id } = await context.params;
  const neg = await prisma.negotiation.findUnique({
    where: { id },
    include: {
      task: { select: { clientId: true } },
      proposal: { select: { freelancerId: true } },
    },
  });

  if (!neg) {
    return new Response(JSON.stringify({ error: "Negotiation not found" }), { status: 404 });
  }
  if (session.role === "CLIENT" && neg.task.clientId !== session.userId) {
    return new Response(JSON.stringify({ error: "Forbidden" }), { status: 403 });
  }
  if (session.role === "FREELANCER" && neg.proposal.freelancerId !== session.userId) {
    return new Response(JSON.stringify({ error: "Forbidden" }), { status: 403 });
  }

  const encoder = new TextEncoder();

  const stream = new ReadableStream({
    async start(controller) {
      let lastSnapshot = "";
      let closed = false;

      const sendSnapshot = async () => {
        if (closed) return;
        const current = await prisma.negotiation.findUnique({
          where: { id },
          include: {
            transaction: {
              select: {
                state: true,
                agreedAmountCents: true,
                agreement: {
                  select: { version: true, sha256Hash: true, lockedAt: true },
                },
              },
            },
            messages: { orderBy: { createdAt: "asc" } },
            activityLogs:
              session.role === "FREELANCER"
                ? false
                : { orderBy: { createdAt: "desc" } },
          },
        });

        if (!current) return;

        const payload =
          session.role === "FREELANCER"
            ? {
                id: current.id,
                status: current.status,
                roundCount: current.roundCount,
                maxRounds: current.maxRounds,
                currentOfferCents: current.currentOfferCents,
                lastActorRole: current.lastActorRole,
                transactionState: current.transaction.state,
                agreement: current.transaction.agreement,
                messages: current.messages.map(serializeNegotiationMessageForFreelancer),
              }
            : {
                id: current.id,
                status: current.status,
                roundCount: current.roundCount,
                maxRounds: current.maxRounds,
                currentOfferCents: current.currentOfferCents,
                lastActorRole: current.lastActorRole,
                transactionState: current.transaction.state,
                agreement: current.transaction.agreement,
                messages: current.messages,
                activityLogs: current.activityLogs,
              };

        const serialized = JSON.stringify(payload);
        if (serialized !== lastSnapshot) {
          lastSnapshot = serialized;
          controller.enqueue(encoder.encode(`data: ${serialized}\n\n`));
        }
      };

      await sendSnapshot();
      const interval = setInterval(() => {
        sendSnapshot().catch(() => {});
      }, 1500);

      req.signal.addEventListener("abort", () => {
        closed = true;
        clearInterval(interval);
        try {
          controller.close();
        } catch {
          // ignore already closed
        }
      });
    },
  });

  return new Response(stream, {
    headers: {
      "Content-Type": "text/event-stream",
      "Cache-Control": "no-cache, no-transform",
      Connection: "keep-alive",
    },
  });
}
