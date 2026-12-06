import { NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { handleApiError, requireApiSession } from "@/modules/auth/guards";
import { fundTaskSchema } from "@/lib/validation/task";
import { EscrowError } from "@/modules/escrow";
import { transitionTransaction } from "@/modules/state-machine/service";
import { StateTransitionError } from "@/modules/state-machine/transitions";

export async function POST(
  req: Request,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const session = await requireApiSession(["CLIENT"]);
    const { id } = await context.params;
    const body = await req.json();
    const parsed = fundTaskSchema.safeParse(body);

    if (!parsed.success) {
      return NextResponse.json(
        { error: "Commission acknowledgement required before funding", details: parsed.error.flatten() },
        { status: 400 }
      );
    }

    const task = await prisma.task.findUnique({
      where: { id },
      include: { transaction: true },
    });
    if (!task || !task.transaction) {
      return NextResponse.json({ error: "Task not found" }, { status: 404 });
    }
    if (task.clientId !== session.userId) {
      return NextResponse.json({ error: "Forbidden" }, { status: 403 });
    }

    const txnId = task.transaction.id;

    const updated = await prisma.$transaction(async (tx) => {
      await tx.task.update({
        where: { id: task.id },
        data: {
          commissionAcknowledged: true,
          commissionAckAt: task.commissionAckAt ?? new Date(),
        },
      });

      const funded = await transitionTransaction({
        transactionId: txnId,
        toState: "FUNDED",
        actorId: session.userId,
        actorRole: "CLIENT",
        reason: "Client acknowledged 10% savings commission and funded escrow",
        overrides: { commissionAcknowledged: true },
        tx,
      });

      if (parsed.data.publishImmediately) {
        const published = await transitionTransaction({
          transactionId: txnId,
          toState: "PUBLISHED",
          actorId: session.userId,
          actorRole: "CLIENT",
          reason: "Client published funded task to marketplace",
          overrides: { isFunded: true, commissionAcknowledged: true },
          tx,
        });
        return published.transaction;
      }

      return funded.transaction;
    });

    return NextResponse.json({ transaction: updated });
  } catch (error) {
    if (error instanceof EscrowError) {
      return NextResponse.json({ error: error.message }, { status: 400 });
    }
    if (error instanceof StateTransitionError) {
      return NextResponse.json({ error: error.message }, { status: error.status });
    }
    return handleApiError(error);
  }
}
