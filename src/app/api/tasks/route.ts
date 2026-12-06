import { NextResponse } from "next/server";
import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/db";
import { handleApiError, requireApiSession } from "@/modules/auth/guards";
import { serializeTaskForFreelancer } from "@/modules/auth/serializers";
import { createTaskSchema } from "@/lib/validation/task";
import { EscrowError } from "@/modules/escrow";
import { DEFAULT_COMMISSION_BPS } from "@/modules/escrow/money";
import { transitionTransaction } from "@/modules/state-machine/service";
import { StateTransitionError } from "@/modules/state-machine/transitions";

export async function GET() {
  try {
    const session = await requireApiSession();

    if (session.role === "CLIENT") {
      const tasks = await prisma.task.findMany({
        where: { clientId: session.userId, isHistorical: false },
        include: {
          acceptanceChecks: { orderBy: { orderIndex: "asc" } },
          privateEvalConfig: true,
          transaction: true,
          _count: { select: { proposals: true } },
        },
        orderBy: { createdAt: "desc" },
      });
      return NextResponse.json({ tasks });
    }

    if (session.role === "FREELANCER") {
      const tasks = await prisma.task.findMany({
        where: {
          isHistorical: false,
          transaction: {
            state: { in: ["PUBLISHED", "NEGOTIATING"] },
          },
        },
        include: {
          acceptanceChecks: { orderBy: { orderIndex: "asc" } },
          transaction: {
            select: {
              id: true,
              state: true,
              agreedAmountCents: true,
              revisionsUsed: true,
              reviewDeadlineAt: true,
            },
          },
          client: { select: { id: true, name: true } },
        },
        orderBy: { createdAt: "desc" },
      });
      return NextResponse.json({
        tasks: tasks.map((t) => serializeTaskForFreelancer(t)),
      });
    }

    // ADMIN
    const tasks = await prisma.task.findMany({
      where: { isHistorical: false },
      include: {
        acceptanceChecks: { orderBy: { orderIndex: "asc" } },
        transaction: true,
        client: { select: { id: true, name: true, email: true } },
      },
      orderBy: { createdAt: "desc" },
    });
    return NextResponse.json({ tasks });
  } catch (error) {
    return handleApiError(error);
  }
}

export async function POST(req: Request) {
  try {
    const session = await requireApiSession(["CLIENT"]);
    const body = await req.json();
    const parsed = createTaskSchema.safeParse(body);

    if (!parsed.success) {
      return NextResponse.json(
        { error: "Invalid task payload", details: parsed.error.flatten() },
        { status: 400 }
      );
    }

    const data = parsed.data;
    if (data.fundAndPublish && !data.commissionAcknowledged) {
      return NextResponse.json(
        { error: "You must acknowledge the 10% savings commission before funding." },
        { status: 400 }
      );
    }

    const deadlineDate = new Date(data.deadline);
    if (deadlineDate.getTime() <= Date.now()) {
      return NextResponse.json(
        { error: "Deadline must be in the future." },
        { status: 400 }
      );
    }

    const result = await prisma.$transaction(async (tx) => {
      const task = await tx.task.create({
        data: {
          clientId: session.userId,
          title: data.title.trim(),
          description: data.description.trim(),
          category: data.category,
          complexity: data.complexity,
          deliverablesJson: data.deliverables as Prisma.InputJsonValue,
          maxBudgetCents: data.maxBudgetCents,
          commissionBps: DEFAULT_COMMISSION_BPS,
          commissionAcknowledged: data.commissionAcknowledged,
          commissionAckAt: data.commissionAcknowledged ? new Date() : null,
          deadline: deadlineDate,
          revisionLimit: data.revisionLimit,
          reviewWindowMinutes: data.reviewWindowMinutes,
          acceptanceChecks: {
            create: data.acceptanceChecks.map((check, idx) => ({
              orderIndex: idx,
              checkType: check.checkType,
              label: check.label.trim(),
              description: check.description.trim(),
              configJson: check.configJson as Prisma.InputJsonValue,
              required: check.required,
            })),
          },
          privateEvalConfig: {
            create: {
              internalNotes: data.privateEvalConfig.internalNotes,
              weightsJson: data.privateEvalConfig.weights as Prisma.InputJsonValue,
              priorityBias: data.privateEvalConfig.priorityBias,
            },
          },
        },
        include: {
          acceptanceChecks: { orderBy: { orderIndex: "asc" } },
          privateEvalConfig: true,
        },
      });

      const txn = await tx.transaction.create({
        data: {
          taskId: task.id,
          clientId: session.userId,
          state: "CREATED",
          maxBudgetCents: data.maxBudgetCents,
          commissionBps: DEFAULT_COMMISSION_BPS,
        },
      });

      await tx.transactionEvent.create({
        data: {
          transactionId: txn.id,
          fromState: null,
          toState: "CREATED",
          actorId: session.userId,
          actorRole: "CLIENT",
          reason: "Procurement task created",
        },
      });

      let currentTxn = txn;

      if (data.fundAndPublish) {
        await transitionTransaction({
          transactionId: txn.id,
          toState: "FUNDED",
          actorId: session.userId,
          actorRole: "CLIENT",
          reason: "Client funded escrow",
          overrides: { commissionAcknowledged: true },
          tx,
        });

        const pub = await transitionTransaction({
          transactionId: txn.id,
          toState: "PUBLISHED",
          actorId: session.userId,
          actorRole: "CLIENT",
          reason: "Client published funded task to marketplace",
          overrides: { isFunded: true, commissionAcknowledged: true },
          tx,
        });
        currentTxn = pub.transaction;
      }

      return { task, transaction: currentTxn };
    });

    return NextResponse.json(result, { status: 201 });
  } catch (error) {
    if (error instanceof EscrowError || error instanceof StateTransitionError) {
      return NextResponse.json({ error: error.message }, { status: 400 });
    }
    return handleApiError(error);
  }
}
