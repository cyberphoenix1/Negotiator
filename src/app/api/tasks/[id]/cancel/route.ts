import { NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { handleApiError, requireApiSession } from "@/modules/auth/guards";
import { EscrowError } from "@/modules/escrow";
import { transitionTransaction } from "@/modules/state-machine/service";
import { StateTransitionError } from "@/modules/state-machine/transitions";

export async function POST(
  _req: Request,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const session = await requireApiSession(["CLIENT", "ADMIN"]);
    const { id } = await context.params;

    const task = await prisma.task.findUnique({
      where: { id },
      include: { transaction: true },
    });
    if (!task || !task.transaction) {
      return NextResponse.json({ error: "Task not found" }, { status: 404 });
    }
    if (session.role === "CLIENT" && task.clientId !== session.userId) {
      return NextResponse.json({ error: "Forbidden" }, { status: 403 });
    }

    const cancelled = await transitionTransaction({
      transactionId: task.transaction.id,
      toState: "CANCELLED",
      actorId: session.userId,
      actorRole: session.role === "ADMIN" ? "ADMIN" : "CLIENT",
      reason: "Cancelled before agreement lock",
    });

    return NextResponse.json({ transaction: cancelled.transaction });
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
