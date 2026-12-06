import { createHash } from "crypto";
import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/db";
import { transitionTransaction } from "@/modules/state-machine/service";

export interface AgreementCheckSnapshot {
  id: string;
  orderIndex: number;
  checkType: string;
  label: string;
  description: string;
  configJson: unknown;
  required: boolean;
}

export interface CanonicalAgreementInput {
  version: number;
  taskId: string;
  proposalId: string;
  clientId: string;
  freelancerId: string;
  agreedPriceCents: number;
  deadlineIso: string;
  revisionLimit: number;
  reviewWindowMinutes: number;
  deliverables: string[];
  acceptanceChecks: AgreementCheckSnapshot[];
}

function sortObjectKeysDeep(value: unknown): unknown {
  if (Array.isArray(value)) {
    return value.map(sortObjectKeysDeep);
  }
  if (value !== null && typeof value === "object") {
    const obj = value as Record<string, unknown>;
    const sorted: Record<string, unknown> = {};
    for (const key of Object.keys(obj).sort()) {
      sorted[key] = sortObjectKeysDeep(obj[key]);
    }
    return sorted;
  }
  return value;
}

/**
 * Produces a deterministic canonical JSON string for an agreement.
 */
export function buildCanonicalAgreementJson(input: CanonicalAgreementInput): string {
  const normalized = {
    version: input.version,
    taskId: input.taskId,
    proposalId: input.proposalId,
    clientId: input.clientId,
    freelancerId: input.freelancerId,
    agreedPriceCents: input.agreedPriceCents,
    deadlineIso: input.deadlineIso,
    revisionLimit: input.revisionLimit,
    reviewWindowMinutes: input.reviewWindowMinutes,
    deliverables: [...input.deliverables],
    acceptanceChecks: [...input.acceptanceChecks]
      .sort((a, b) => a.orderIndex - b.orderIndex)
      .map((c) => ({
        id: c.id,
        orderIndex: c.orderIndex,
        checkType: c.checkType,
        label: c.label,
        description: c.description,
        configJson: sortObjectKeysDeep(c.configJson),
        required: c.required,
      })),
  };

  return JSON.stringify(sortObjectKeysDeep(normalized));
}

/**
 * Computes SHA-256 hex digest of the canonical agreement JSON.
 */
export function computeAgreementHash(canonicalJson: string): string {
  return createHash("sha256").update(canonicalJson, "utf8").digest("hex");
}

export function verifyAgreementHash(canonicalJson: string, expectedHash: string): boolean {
  return computeAgreementHash(canonicalJson) === expectedHash;
}

export interface LockAgreementParams {
  transactionId: string;
  proposalId: string;
  freelancerId: string;
  agreedPriceCents: number;
  actorId: string;
  actorRole: "AGENT" | "FREELANCER" | "SYSTEM";
  tx?: Prisma.TransactionClient;
}

/**
 * Locks a versioned contractual agreement with SHA-256 hash, reserves funds in escrow
 * via the state machine (NEGOTIATING -> AGREED), and advances to IN_PROGRESS.
 */
export async function lockAgreementAndReserveEscrow(params: LockAgreementParams) {
  const execute = async (db: Prisma.TransactionClient) => {
    const txn = await db.transaction.findUnique({
      where: { id: params.transactionId },
      include: {
        task: {
          include: {
            acceptanceChecks: { orderBy: { orderIndex: "asc" } },
          },
        },
        agreement: true,
      },
    });

    if (!txn) {
      throw new Error("Transaction not found");
    }
    if (txn.agreement) {
      throw new Error("Agreement is already locked for this transaction.");
    }
    if (params.agreedPriceCents <= 0 || params.agreedPriceCents > txn.maxBudgetCents) {
      throw new Error("Agreed price must be positive and within client max budget.");
    }

    const deliverables = Array.isArray(txn.task.deliverablesJson)
      ? (txn.task.deliverablesJson as string[])
      : [];

    const checksSnapshot: AgreementCheckSnapshot[] = txn.task.acceptanceChecks.map((c) => ({
      id: c.id,
      orderIndex: c.orderIndex,
      checkType: c.checkType,
      label: c.label,
      description: c.description,
      configJson: c.configJson,
      required: c.required,
    }));

    const version = 1;
    const canonicalJson = buildCanonicalAgreementJson({
      version,
      taskId: txn.taskId,
      proposalId: params.proposalId,
      clientId: txn.clientId,
      freelancerId: params.freelancerId,
      agreedPriceCents: params.agreedPriceCents,
      deadlineIso: txn.task.deadline.toISOString(),
      revisionLimit: txn.task.revisionLimit,
      reviewWindowMinutes: txn.task.reviewWindowMinutes,
      deliverables,
      acceptanceChecks: checksSnapshot,
    });

    const sha256Hash = computeAgreementHash(canonicalJson);
    const now = new Date();

    const agreement = await db.agreement.create({
      data: {
        transactionId: txn.id,
        taskId: txn.taskId,
        proposalId: params.proposalId,
        version,
        agreedPriceCents: params.agreedPriceCents,
        deadline: txn.task.deadline,
        revisionLimit: txn.task.revisionLimit,
        reviewWindowMinutes: txn.task.reviewWindowMinutes,
        deliverablesJson: deliverables as Prisma.InputJsonValue,
        checksSnapshotJson: checksSnapshot as unknown as Prisma.InputJsonValue,
        canonicalJson,
        sha256Hash,
        clientAgreedAt: now,
        freelancerAgreedAt: now,
        lockedAt: now,
      },
    });

    await db.proposal.update({
      where: { id: params.proposalId },
      data: { status: "ACCEPTED" },
    });

    // NEGOTIATING -> AGREED triggers escrow.reserve(...) inside state machine
    await transitionTransaction({
      transactionId: txn.id,
      toState: "AGREED",
      actorId: params.actorId,
      actorRole: params.actorRole,
      reason: `Agreement v${version} locked (SHA-256: ${sha256Hash.slice(0, 12)}...)`,
      overrides: {
        agreedAmountCents: params.agreedPriceCents,
        hasLockedAgreement: true,
      },
      updateData: {
        freelancer: { connect: { id: params.freelancerId } },
        activeProposalId: params.proposalId,
        agreedAmountCents: params.agreedPriceCents,
      },
      tx: db,
    });

    // Advance AGREED -> IN_PROGRESS so freelancer can deliver work
    const inProgress = await transitionTransaction({
      transactionId: txn.id,
      toState: "IN_PROGRESS",
      actorId: params.actorId,
      actorRole: "SYSTEM",
      reason: "Agreement locked and escrow reserved; work in progress",
      overrides: {
        agreedAmountCents: params.agreedPriceCents,
        hasLockedAgreement: true,
      },
      tx: db,
    });

    return { agreement, transaction: inProgress.transaction };
  };

  return params.tx ? execute(params.tx) : prisma.$transaction((tx) => execute(tx));
}
