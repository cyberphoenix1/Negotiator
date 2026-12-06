import { NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { handleApiError, requireApiSession } from "@/modules/auth/guards";
import { transitionTransaction } from "@/modules/state-machine/service";
import { StateTransitionError } from "@/modules/state-machine/transitions";

export async function POST(
  _req: Request,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const session = await requireApiSession(["CLIENT"]);
    const { id } = await context.params;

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

    const res = await transitionTransaction({
      transactionId: task.transaction.id,
      toState: "PUBLISHED",
      actorId: session.userId,
      actorRole: "CLIENT",
      reason: "Client published funded task",
    });

    return NextResponse.json({ transaction: res.transaction });
  } catch (error) {
    if (error instanceof StateTransitionError) {
      return NextResponse.json({ error: error.message }, { status: error.status });
    }
    return handleApiError(error);
  }
}
