import { describe, it, expect, afterEach } from "vitest";
import { centsToSmallestUnit, smallestUnitToCents } from "@/modules/escrow/money";
import { getEscrowProvider } from "@/modules/escrow";
import { SimulatedEscrowProvider } from "@/modules/escrow/simulated-provider";
import { transitionTransaction } from "@/modules/state-machine/service";
import { StateTransitionError } from "@/modules/state-machine/transitions";

describe("Escrow refactor: provider selection, token unit conversion, and guards", () => {
  const originalProvider = process.env.ESCROW_PROVIDER;

  afterEach(() => {
    if (originalProvider === undefined) {
      delete process.env.ESCROW_PROVIDER;
    } else {
      process.env.ESCROW_PROVIDER = originalProvider;
    }
  });

  it("converts integer cents to on-chain token smallest units and back without precision loss", () => {
    // $12.34 = 1234 cents -> 6-decimal token (e.g. USDC): 12_340_000n
    const usdcUnits = centsToSmallestUnit(1234, 6);
    expect(usdcUnits).toBe(12_340_000n);
    expect(smallestUnitToCents(usdcUnits, 6)).toBe(1234);

    // $100.00 = 10000 cents -> 8-decimal token: 10_000_000_000n
    const btcUnits = centsToSmallestUnit(10_000, 8);
    expect(btcUnits).toBe(10_000_000_000n);
    expect(smallestUnitToCents(btcUnits, 8)).toBe(10_000);

    // 2-decimal token = 1:1 with cents
    expect(centsToSmallestUnit(500, 2)).toBe(500n);
    expect(smallestUnitToCents(500n, 2)).toBe(500);
  });

  it("selects simulated provider by default, tachi when configured, and fails fast for unknown", () => {
    delete process.env.ESCROW_PROVIDER;
    const sim = getEscrowProvider();
    expect(sim.isSimulated).toBe(true);

    process.env.ESCROW_PROVIDER = "tachi";
    const tachi = getEscrowProvider();
    expect(tachi.isSimulated).toBe(false);
    expect(tachi.providerName).toContain("Tachi");

    process.env.ESCROW_PROVIDER = "invalid_provider";
    expect(() => getEscrowProvider()).toThrow(/Unknown ESCROW_PROVIDER/i);
  });

  it("rejects invalid state transitions before any escrow operation can run", async () => {
    // Pass a minimal mock Prisma tx client that would fail if any escrow write were attempted
    let escrowWriteAttempted = false;
    const mockTx = {
      transaction: {
        findUnique: async () => ({
          id: "txn_mock",
          state: "SUBMITTED",
          maxBudgetCents: 100_000,
          agreedAmountCents: 75_000,
          commissionBps: 1000,
          clientId: "c1",
          freelancerId: "f1",
          activeProposalId: "p1",
          revisionsUsed: 0,
          reviewDeadlineAt: null,
          task: { title: "Mock", commissionAcknowledged: true, revisionLimit: 2 },
          agreement: { id: "agr_1" },
          deliveries: [{ id: "del_1" }],
          evaluations: [],
          disputes: [],
        }),
      },
      escrowOperation: {
        findUnique: async () => {
          escrowWriteAttempted = true;
          return null;
        },
      },
      ledgerAccount: {
        update: async () => {
          escrowWriteAttempted = true;
          throw new Error("Should never reach ledgerAccount.update");
        },
      },
    } as unknown as Parameters<typeof transitionTransaction>[0]["tx"];

    // SUBMITTED -> SETTLED is invalid (must go through EVALUATING -> AWAITING_CLIENT_REVIEW -> APPROVED)
    await expect(
      transitionTransaction({
        transactionId: "txn_mock",
        toState: "SETTLED",
        actorId: "c1",
        actorRole: "CLIENT",
        reason: "Attempt premature settle",
        tx: mockTx,
      })
    ).rejects.toThrow(StateTransitionError);

    expect(escrowWriteAttempted).toBe(false);
  });

  it("is idempotent per (transactionId, operation) and never double-debits on retry", async () => {
    const provider = new SimulatedEscrowProvider();
    let walletBalance = 100_000;
    let escrowBalance = 0;
    let ledgerWrites = 0;
    const ops = new Map<string, unknown>();

    const mockTx = {
      escrowOperation: {
        findUnique: async ({ where }: { where: { transactionId_operation: { transactionId: string; operation: string } } }) => {
          const key = `${where.transactionId_operation.transactionId}:${where.transactionId_operation.operation}`;
          return ops.get(key) ?? null;
        },
        upsert: async ({ where, create }: { where: { transactionId_operation: { transactionId: string; operation: string } }; create: unknown }) => {
          const key = `${where.transactionId_operation.transactionId}:${where.transactionId_operation.operation}`;
          ops.set(key, create);
          return create;
        },
      },
      ledgerAccount: {
        findUnique: async () => ({ id: "cw_1", balanceCents: walletBalance }),
        findFirst: async () => ({ id: "esc_1", balanceCents: escrowBalance }),
        update: async ({ where, data }: { where: { id: string }; data: { balanceCents: { decrement?: number; increment?: number } } }) => {
          if (where.id === "cw_1" && data.balanceCents.decrement) walletBalance -= data.balanceCents.decrement;
          if (where.id === "esc_1" && data.balanceCents.increment) escrowBalance += data.balanceCents.increment;
          return {};
        },
      },
      ledgerEntry: {
        create: async () => {
          ledgerWrites += 1;
          return { id: `le_${ledgerWrites}` };
        },
      },
    } as unknown as Parameters<typeof provider.fund>[0]["tx"];

    const first = await provider.fund({
      transactionId: "txn_idem_1",
      clientId: "c1",
      amountCents: 25_000,
      commissionAcknowledged: true,
      tx: mockTx,
    });
    const second = await provider.fund({
      transactionId: "txn_idem_1",
      clientId: "c1",
      amountCents: 25_000,
      commissionAcknowledged: true,
      tx: mockTx,
    });

    expect(first.success).toBe(true);
    expect(first.status).toBe("CONFIRMED");
    expect(first.txRef).toBeNull();
    expect(second).toEqual(first);
    expect(walletBalance).toBe(75_000);
    expect(escrowBalance).toBe(25_000);
    expect(ledgerWrites).toBe(1);
  });
});
