import {
  EscrowOperationType,
  LedgerAccountType,
  LedgerEntryType,
  Prisma,
  type EscrowOperation,
  type LedgerEntry,
} from "@prisma/client";
import { prisma } from "@/lib/db";
import {
  assertPositiveCents,
  assertValidCents,
  calculateSettlementBreakdown,
  DEFAULT_COMMISSION_BPS,
  formatCents,
} from "./money";
import type {
  DisputeResolveEscrowParams,
  EscrowOpResult,
  EscrowProvider,
  FundEscrowParams,
  HoldEscrowParams,
  RefundEscrowParams,
  ReserveEscrowParams,
  SettleEscrowParams,
  WalletInitParams,
} from "./provider";

type DbClient = Prisma.TransactionClient | typeof prisma;

export class EscrowError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "EscrowError";
  }
}

async function ensureSystemAccount(
  db: DbClient,
  accountType: LedgerAccountType,
  label: string
) {
  const existing = await db.ledgerAccount.findFirst({
    where: { ownerId: null, accountType },
  });
  if (existing) return existing;
  return db.ledgerAccount.create({
    data: {
      ownerId: null,
      accountType,
      label,
      balanceCents: 0,
      isSimulated: true,
    },
  });
}

async function ensureUserWalletRecord(
  db: DbClient,
  ownerId: string,
  accountType: "CLIENT_WALLET" | "FREELANCER_WALLET",
  defaultLabel: string
) {
  const existing = await db.ledgerAccount.findUnique({
    where: { ownerId_accountType: { ownerId, accountType } },
  });
  if (existing) return existing;
  return db.ledgerAccount.create({
    data: {
      ownerId,
      accountType,
      label: defaultLabel,
      balanceCents: 0,
      isSimulated: true,
    },
  });
}

/**
 * Checks/records idempotent escrow operation per (transactionId, operation).
 * Enforced by DB unique constraint @@unique([transactionId, operation]).
 */
async function runIdempotentEscrowOp(
  db: DbClient,
  transactionId: string,
  operation: EscrowOperationType,
  fn: () => Promise<EscrowOpResult>
): Promise<EscrowOpResult> {
  const existing = await db.escrowOperation.findUnique({
    where: { transactionId_operation: { transactionId, operation } },
  });

  if (existing && existing.status === "CONFIRMED" && existing.resultJson) {
    return existing.resultJson as unknown as EscrowOpResult;
  }

  const result = await fn();

  await db.escrowOperation.upsert({
    where: { transactionId_operation: { transactionId, operation } },
    create: {
      transactionId,
      operation,
      status: result.status,
      txRef: result.txRef,
      isSimulated: result.isSimulated,
      resultJson: result as unknown as Prisma.InputJsonValue,
    },
    update: {
      status: result.status,
      txRef: result.txRef,
      resultJson: result as unknown as Prisma.InputJsonValue,
    },
  });

  return result;
}

/**
 * Simulated double-entry escrow ledger.
 * IMPORTANT: All funds and transfers are simulated; no real money or on-chain transactions occur.
 */
export class SimulatedEscrowProvider implements EscrowProvider {
  readonly isSimulated = true;
  readonly providerName = "SimulatedEscrowProvider (Double-Entry Internal Ledger, No Real Funds)";

  async fund(params: FundEscrowParams): Promise<EscrowOpResult> {
    if (!params.commissionAcknowledged) {
      throw new EscrowError(
        "Client must acknowledge the 10% savings commission before funding simulated escrow."
      );
    }
    assertPositiveCents(params.amountCents, "fund amountCents");

    const run = async (db: DbClient): Promise<EscrowOpResult> =>
      runIdempotentEscrowOp(db, params.transactionId, EscrowOperationType.FUND, async () => {
        const clientWallet = await ensureUserWalletRecord(
          db,
          params.clientId,
          "CLIENT_WALLET",
          "Client Simulated Wallet"
        );
        if (clientWallet.balanceCents < params.amountCents) {
          throw new EscrowError(
            `Insufficient simulated wallet balance (${formatCents(
              clientWallet.balanceCents
            )} available, ${formatCents(params.amountCents)} required).`
          );
        }

        const escrowPool = await ensureSystemAccount(
          db,
          LedgerAccountType.ESCROW_HOLD,
          "Simulated Escrow Hold Pool"
        );

        await db.ledgerAccount.update({
          where: { id: clientWallet.id },
          data: { balanceCents: { decrement: params.amountCents } },
        });
        await db.ledgerAccount.update({
          where: { id: escrowPool.id },
          data: { balanceCents: { increment: params.amountCents } },
        });

        const entry = await db.ledgerEntry.create({
          data: {
            transactionId: params.transactionId,
            debitAccountId: clientWallet.id,
            creditAccountId: escrowPool.id,
            amountCents: params.amountCents,
            entryType: LedgerEntryType.FUND_ESCROW,
            description:
              params.description ??
              `Simulated escrow funded (${formatCents(params.amountCents)})`,
            isSimulated: true,
          },
        });

        return {
          success: true,
          txRef: null,
          status: "CONFIRMED",
          isSimulated: true,
          ledgerEntryIds: [entry.id],
        };
      });

    return params.tx ? run(params.tx) : prisma.$transaction((tx) => run(tx));
  }

  async reserve(params: ReserveEscrowParams): Promise<EscrowOpResult> {
    assertPositiveCents(params.agreedAmountCents, "agreedAmountCents");
    assertPositiveCents(params.maxBudgetCents, "maxBudgetCents");
    if (params.agreedAmountCents > params.maxBudgetCents) {
      throw new EscrowError("Cannot reserve more than funded max budget.");
    }

    const run = async (db: DbClient): Promise<EscrowOpResult> =>
      runIdempotentEscrowOp(db, params.transactionId, EscrowOperationType.RESERVE, async () => {
        const escrowPool = await ensureSystemAccount(
          db,
          LedgerAccountType.ESCROW_HOLD,
          "Simulated Escrow Hold Pool"
        );

        const entry = await db.ledgerEntry.create({
          data: {
            transactionId: params.transactionId,
            debitAccountId: escrowPool.id,
            creditAccountId: escrowPool.id,
            amountCents: params.agreedAmountCents,
            entryType: LedgerEntryType.RESERVE_AGREEMENT,
            description:
              params.description ??
              `Reserved ${formatCents(params.agreedAmountCents)} in simulated escrow under locked agreement`,
            isSimulated: true,
          },
        });

        return {
          success: true,
          txRef: null,
          status: "CONFIRMED",
          isSimulated: true,
          ledgerEntryIds: [entry.id],
        };
      });

    return params.tx ? run(params.tx) : prisma.$transaction((tx) => run(tx));
  }

  async settle(params: SettleEscrowParams): Promise<EscrowOpResult> {
    const breakdown = calculateSettlementBreakdown({
      maxBudgetCents: params.maxBudgetCents,
      agreedAmountCents: params.agreedAmountCents,
      commissionBps: params.commissionBps ?? DEFAULT_COMMISSION_BPS,
    });

    const run = async (db: DbClient): Promise<EscrowOpResult> =>
      runIdempotentEscrowOp(db, params.transactionId, EscrowOperationType.SETTLE, async () => {
        const escrowPool = await ensureSystemAccount(
          db,
          LedgerAccountType.ESCROW_HOLD,
          "Simulated Escrow Hold Pool"
        );
        if (escrowPool.balanceCents < breakdown.maxBudgetCents) {
          throw new EscrowError(
            `Simulated escrow pool balance (${formatCents(
              escrowPool.balanceCents
            )}) is below transaction max budget (${formatCents(breakdown.maxBudgetCents)}).`
          );
        }

        const freelancerWallet = await ensureUserWalletRecord(
          db,
          params.freelancerId,
          "FREELANCER_WALLET",
          "Freelancer Simulated Earnings"
        );
        const clientWallet = await ensureUserWalletRecord(
          db,
          params.clientId,
          "CLIENT_WALLET",
          "Client Simulated Wallet"
        );
        const agentCommissionAcct = await ensureSystemAccount(
          db,
          LedgerAccountType.AGENT_COMMISSION,
          "BidPilot Agent Commission (Simulated)"
        );

        const entryIds: string[] = [];

        // 1. Pay freelancer full agreed amount
        await db.ledgerAccount.update({
          where: { id: escrowPool.id },
          data: { balanceCents: { decrement: breakdown.freelancerPayoutCents } },
        });
        await db.ledgerAccount.update({
          where: { id: freelancerWallet.id },
          data: { balanceCents: { increment: breakdown.freelancerPayoutCents } },
        });
        const freelancerEntry = await db.ledgerEntry.create({
          data: {
            transactionId: params.transactionId,
            debitAccountId: escrowPool.id,
            creditAccountId: freelancerWallet.id,
            amountCents: breakdown.freelancerPayoutCents,
            entryType: LedgerEntryType.SETTLE_FREELANCER,
            description: `Simulated settlement payout to freelancer (${formatCents(
              breakdown.freelancerPayoutCents
            )})`,
            isSimulated: true,
          },
        });
        entryIds.push(freelancerEntry.id);

        // 2. Pay agent commission from savings
        if (breakdown.agentCommissionCents > 0) {
          await db.ledgerAccount.update({
            where: { id: escrowPool.id },
            data: { balanceCents: { decrement: breakdown.agentCommissionCents } },
          });
          await db.ledgerAccount.update({
            where: { id: agentCommissionAcct.id },
            data: { balanceCents: { increment: breakdown.agentCommissionCents } },
          });
          const commEntry = await db.ledgerEntry.create({
            data: {
              transactionId: params.transactionId,
              debitAccountId: escrowPool.id,
              creditAccountId: agentCommissionAcct.id,
              amountCents: breakdown.agentCommissionCents,
              entryType: LedgerEntryType.SETTLE_COMMISSION,
              description: `Simulated agent commission (10% of ${formatCents(
                breakdown.savingsCents
              )} savings = ${formatCents(breakdown.agentCommissionCents)})`,
              isSimulated: true,
            },
          });
          entryIds.push(commEntry.id);
        }

        // 3. Refund remaining savings to client
        if (breakdown.clientRefundCents > 0) {
          await db.ledgerAccount.update({
            where: { id: escrowPool.id },
            data: { balanceCents: { decrement: breakdown.clientRefundCents } },
          });
          await db.ledgerAccount.update({
            where: { id: clientWallet.id },
            data: { balanceCents: { increment: breakdown.clientRefundCents } },
          });
          const refundEntry = await db.ledgerEntry.create({
            data: {
              transactionId: params.transactionId,
              debitAccountId: escrowPool.id,
              creditAccountId: clientWallet.id,
              amountCents: breakdown.clientRefundCents,
              entryType: LedgerEntryType.REFUND_CLIENT,
              description: `Simulated savings refund to client (${formatCents(
                breakdown.clientRefundCents
              )})`,
              isSimulated: true,
            },
          });
          entryIds.push(refundEntry.id);
        }

        return {
          success: true,
          txRef: null,
          status: "CONFIRMED",
          isSimulated: true,
          ledgerEntryIds: entryIds,
          breakdown,
        };
      });

    return params.tx ? run(params.tx) : prisma.$transaction((tx) => run(tx));
  }

  async refund(params: RefundEscrowParams): Promise<EscrowOpResult> {
    if (params.hasLockedAgreement && !params.isDisputeResolution) {
      throw new EscrowError(
        "Client cannot withdraw or refund reserved funds after an agreement is locked."
      );
    }
    assertPositiveCents(params.amountCents, "refund amountCents");

    const run = async (db: DbClient): Promise<EscrowOpResult> =>
      runIdempotentEscrowOp(db, params.transactionId, EscrowOperationType.REFUND, async () => {
        const escrowPool = await ensureSystemAccount(
          db,
          LedgerAccountType.ESCROW_HOLD,
          "Simulated Escrow Hold Pool"
        );
        if (escrowPool.balanceCents < params.amountCents) {
          throw new EscrowError("Insufficient balance in simulated escrow pool for refund.");
        }

        const clientWallet = await ensureUserWalletRecord(
          db,
          params.clientId,
          "CLIENT_WALLET",
          "Client Simulated Wallet"
        );

        await db.ledgerAccount.update({
          where: { id: escrowPool.id },
          data: { balanceCents: { decrement: params.amountCents } },
        });
        await db.ledgerAccount.update({
          where: { id: clientWallet.id },
          data: { balanceCents: { increment: params.amountCents } },
        });

        const entry = await db.ledgerEntry.create({
          data: {
            transactionId: params.transactionId,
            debitAccountId: escrowPool.id,
            creditAccountId: clientWallet.id,
            amountCents: params.amountCents,
            entryType: params.isDisputeResolution
              ? LedgerEntryType.DISPUTE_REFUND_CLIENT
              : LedgerEntryType.REFUND_CLIENT,
            description:
              params.description ??
              `Simulated full refund to client on cancellation (${formatCents(
                params.amountCents
              )}, 0 commission)`,
            isSimulated: true,
          },
        });

        return {
          success: true,
          txRef: null,
          status: "CONFIRMED",
          isSimulated: true,
          ledgerEntryIds: [entry.id],
        };
      });

    return params.tx ? run(params.tx) : prisma.$transaction((tx) => run(tx));
  }

  async hold(params: HoldEscrowParams): Promise<EscrowOpResult> {
    assertPositiveCents(params.amountCents, "hold amountCents");

    const run = async (db: DbClient): Promise<EscrowOpResult> =>
      runIdempotentEscrowOp(db, params.transactionId, EscrowOperationType.HOLD, async () => {
        const escrowPool = await ensureSystemAccount(
          db,
          LedgerAccountType.ESCROW_HOLD,
          "Simulated Escrow Hold Pool"
        );

        const entry = await db.ledgerEntry.create({
          data: {
            transactionId: params.transactionId,
            debitAccountId: escrowPool.id,
            creditAccountId: escrowPool.id,
            amountCents: params.amountCents,
            entryType: LedgerEntryType.HOLD_DISPUTE,
            description: `Simulated escrow funds held due to dispute: ${params.reason}`,
            isSimulated: true,
          },
        });

        return {
          success: true,
          txRef: null,
          status: "CONFIRMED",
          isSimulated: true,
          ledgerEntryIds: [entry.id],
        };
      });

    return params.tx ? run(params.tx) : prisma.$transaction((tx) => run(tx));
  }

  async resolveDisputeSplit(params: DisputeResolveEscrowParams): Promise<EscrowOpResult> {
    assertPositiveCents(params.maxBudgetCents, "maxBudgetCents");
    assertValidCents(params.freelancerPayoutCents, "freelancerPayoutCents");
    assertValidCents(params.clientRefundCents, "clientRefundCents");

    const commissionBps = params.commissionBps ?? DEFAULT_COMMISSION_BPS;
    let agentCommissionCents = 0;
    let adjustedClientRefundCents = params.clientRefundCents;

    if (params.payCommission && params.freelancerPayoutCents > 0) {
      const savings = params.maxBudgetCents - params.freelancerPayoutCents;
      if (savings > 0) {
        agentCommissionCents = Math.floor((savings * commissionBps) / 10000);
        adjustedClientRefundCents = savings - agentCommissionCents;
      }
    }

    if (
      params.freelancerPayoutCents + agentCommissionCents + adjustedClientRefundCents !==
      params.maxBudgetCents
    ) {
      throw new EscrowError("Dispute resolution split must sum exactly to maxBudgetCents.");
    }

    const run = async (db: DbClient): Promise<EscrowOpResult> =>
      runIdempotentEscrowOp(
        db,
        params.transactionId,
        EscrowOperationType.DISPUTE_RESOLVE,
        async () => {
          const escrowPool = await ensureSystemAccount(
            db,
            LedgerAccountType.ESCROW_HOLD,
            "Simulated Escrow Hold Pool"
          );
          if (escrowPool.balanceCents < params.maxBudgetCents) {
            throw new EscrowError("Insufficient simulated escrow balance for dispute resolution.");
          }

          const freelancerWallet = await ensureUserWalletRecord(
            db,
            params.freelancerId,
            "FREELANCER_WALLET",
            "Freelancer Simulated Earnings"
          );
          const clientWallet = await ensureUserWalletRecord(
            db,
            params.clientId,
            "CLIENT_WALLET",
            "Client Simulated Wallet"
          );
          const agentCommissionAcct = await ensureSystemAccount(
            db,
            LedgerAccountType.AGENT_COMMISSION,
            "BidPilot Agent Commission (Simulated)"
          );

          const entryIds: string[] = [];

          if (params.freelancerPayoutCents > 0) {
            await db.ledgerAccount.update({
              where: { id: escrowPool.id },
              data: { balanceCents: { decrement: params.freelancerPayoutCents } },
            });
            await db.ledgerAccount.update({
              where: { id: freelancerWallet.id },
              data: { balanceCents: { increment: params.freelancerPayoutCents } },
            });
            const e = await db.ledgerEntry.create({
              data: {
                transactionId: params.transactionId,
                debitAccountId: escrowPool.id,
                creditAccountId: freelancerWallet.id,
                amountCents: params.freelancerPayoutCents,
                entryType: LedgerEntryType.DISPUTE_PAYOUT_FREELANCER,
                description:
                  params.description ??
                  `Arbitrated payout to freelancer (${formatCents(params.freelancerPayoutCents)})`,
                isSimulated: true,
              },
            });
            entryIds.push(e.id);
          }

          if (agentCommissionCents > 0) {
            await db.ledgerAccount.update({
              where: { id: escrowPool.id },
              data: { balanceCents: { decrement: agentCommissionCents } },
            });
            await db.ledgerAccount.update({
              where: { id: agentCommissionAcct.id },
              data: { balanceCents: { increment: agentCommissionCents } },
            });
            const e = await db.ledgerEntry.create({
              data: {
                transactionId: params.transactionId,
                debitAccountId: escrowPool.id,
                creditAccountId: agentCommissionAcct.id,
                amountCents: agentCommissionCents,
                entryType: LedgerEntryType.SETTLE_COMMISSION,
                description: `Simulated agent commission after arbitrated settlement (${formatCents(
                  agentCommissionCents
                )})`,
                isSimulated: true,
              },
            });
            entryIds.push(e.id);
          }

          if (adjustedClientRefundCents > 0) {
            await db.ledgerAccount.update({
              where: { id: escrowPool.id },
              data: { balanceCents: { decrement: adjustedClientRefundCents } },
            });
            await db.ledgerAccount.update({
              where: { id: clientWallet.id },
              data: { balanceCents: { increment: adjustedClientRefundCents } },
            });
            const e = await db.ledgerEntry.create({
              data: {
                transactionId: params.transactionId,
                debitAccountId: escrowPool.id,
                creditAccountId: clientWallet.id,
                amountCents: adjustedClientRefundCents,
                entryType: LedgerEntryType.DISPUTE_REFUND_CLIENT,
                description: `Arbitrated refund to client (${formatCents(
                  adjustedClientRefundCents
                )})`,
                isSimulated: true,
              },
            });
            entryIds.push(e.id);
          }

          return {
            success: true,
            txRef: null,
            status: "CONFIRMED",
            isSimulated: true,
            ledgerEntryIds: entryIds,
          };
        }
      );

    return params.tx ? run(params.tx) : prisma.$transaction((tx) => run(tx));
  }

  async ensureUserWallet(params: WalletInitParams): Promise<{ id: string; balanceCents: number }> {
    const run = async (db: DbClient) => {
      const existing = await db.ledgerAccount.findUnique({
        where: {
          ownerId_accountType: { ownerId: params.userId, accountType: params.accountType },
        },
      });
      if (existing) {
        return { id: existing.id, balanceCents: existing.balanceCents };
      }

      const initial = params.initialBalanceCents ?? 0;
      const created = await db.ledgerAccount.create({
        data: {
          ownerId: params.userId,
          accountType: params.accountType,
          label: params.label,
          balanceCents: initial,
          isSimulated: true,
        },
      });

      if (initial > 0) {
        const source = await ensureSystemAccount(
          db,
          LedgerAccountType.PLATFORM_SIMULATED_SOURCE,
          "Simulated Platform Treasury (Source)"
        );
        await db.ledgerEntry.create({
          data: {
            debitAccountId: source.id,
            creditAccountId: created.id,
            amountCents: initial,
            entryType: LedgerEntryType.SIMULATED_TOPUP,
            description: `Initial simulated wallet funding (${formatCents(initial)})`,
            isSimulated: true,
          },
        });
      }

      return { id: created.id, balanceCents: created.balanceCents };
    };

    return params.tx ? run(params.tx) : prisma.$transaction((tx) => run(tx));
  }

  async getWalletBalanceCents(
    userId: string,
    accountType: "CLIENT_WALLET" | "FREELANCER_WALLET"
  ): Promise<number> {
    const acct = await prisma.ledgerAccount.findUnique({
      where: { ownerId_accountType: { ownerId: userId, accountType } },
      select: { balanceCents: true },
    });
    return acct?.balanceCents ?? 0;
  }

  async topUpClientWallet(params: {
    userId: string;
    label: string;
    amountCents: number;
    description?: string;
    tx?: Prisma.TransactionClient;
  }): Promise<{ balanceCents: number; txRef: string | null }> {
    assertPositiveCents(params.amountCents, "topUp amountCents");

    const run = async (db: DbClient) => {
      const source = await ensureSystemAccount(
        db,
        LedgerAccountType.PLATFORM_SIMULATED_SOURCE,
        "Simulated Platform Treasury (Source)"
      );
      const wallet = await ensureUserWalletRecord(
        db,
        params.userId,
        "CLIENT_WALLET",
        params.label
      );

      const updated = await db.ledgerAccount.update({
        where: { id: wallet.id },
        data: { balanceCents: { increment: params.amountCents } },
      });

      await db.ledgerEntry.create({
        data: {
          debitAccountId: source.id,
          creditAccountId: wallet.id,
          amountCents: params.amountCents,
          entryType: LedgerEntryType.SIMULATED_TOPUP,
          description:
            params.description ?? `Simulated wallet top-up (${formatCents(params.amountCents)})`,
          isSimulated: true,
        },
      });

      return { balanceCents: updated.balanceCents, txRef: null };
    };

    return params.tx ? run(params.tx) : prisma.$transaction((tx) => run(tx));
  }

  async getTransactionLedgerEntries(transactionId: string): Promise<LedgerEntry[]> {
    return prisma.ledgerEntry.findMany({
      where: { transactionId },
      orderBy: { createdAt: "desc" },
    });
  }

  async getTransactionEscrowOperations(transactionId: string): Promise<EscrowOperation[]> {
    return prisma.escrowOperation.findMany({
      where: { transactionId },
      orderBy: { createdAt: "desc" },
    });
  }

  async getRecentUserLedgerEntries(
    userId: string,
    accountType: "CLIENT_WALLET" | "FREELANCER_WALLET",
    limit = 6
  ): Promise<LedgerEntry[]> {
    const wallet = await prisma.ledgerAccount.findUnique({
      where: { ownerId_accountType: { ownerId: userId, accountType } },
      select: { id: true },
    });
    if (!wallet) return [];
    return prisma.ledgerEntry.findMany({
      where: { OR: [{ debitAccountId: wallet.id }, { creditAccountId: wallet.id }] },
      orderBy: { createdAt: "desc" },
      take: limit,
    });
  }

  async hasFundedTransaction(transactionId: string, tx?: Prisma.TransactionClient): Promise<boolean> {
    const db = tx ?? prisma;
    const op = await db.escrowOperation.findUnique({
      where: {
        transactionId_operation: {
          transactionId,
          operation: EscrowOperationType.FUND,
        },
      },
      select: { status: true },
    });
    if (op?.status === "CONFIRMED") return true;

    const legacyEntry = await db.ledgerEntry.findFirst({
      where: { transactionId, entryType: LedgerEntryType.FUND_ESCROW },
      select: { id: true },
    });
    return Boolean(legacyEntry);
  }
}
