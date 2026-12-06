import { describe, it, expect } from "vitest";
import {
  calculateSettlementBreakdown,
  DEFAULT_COMMISSION_BPS,
  formatCents,
} from "@/modules/escrow/money";

describe("Money calculations (integer cents)", () => {
  it("computes savings, 10% agent commission, and client refund accurately", () => {
    // Budget $1,200.00 (120000), Agreed $800.00 (80000) -> Savings $400.00 (40000)
    // Commission 10% of $400 = $40.00 (4000), Refund = $360.00 (36000)
    const res = calculateSettlementBreakdown({
      maxBudgetCents: 120_000,
      agreedAmountCents: 80_000,
      commissionBps: DEFAULT_COMMISSION_BPS,
    });

    expect(res.savingsCents).toBe(40_000);
    expect(res.agentCommissionCents).toBe(4_000);
    expect(res.clientRefundCents).toBe(36_000);
    expect(res.freelancerPayoutCents).toBe(80_000);
    expect(res.freelancerPayoutCents + res.agentCommissionCents + res.clientRefundCents).toBe(
      120_000
    );
  });

  it("preserves integer-cent conservation on odd savings amounts", () => {
    // Budget $100.00 (10000), Agreed $98.95 (9895) -> Savings 105 cents
    // Commission = floor(105 * 1000 / 10000) = 10 cents, Refund = 95 cents
    const res = calculateSettlementBreakdown({
      maxBudgetCents: 10_000,
      agreedAmountCents: 9_895,
    });

    expect(res.savingsCents).toBe(105);
    expect(res.agentCommissionCents).toBe(10);
    expect(res.clientRefundCents).toBe(95);
    expect(res.freelancerPayoutCents + res.agentCommissionCents + res.clientRefundCents).toBe(
      10_000
    );
  });

  it("produces zero commission and zero refund when agreed equals max budget", () => {
    const res = calculateSettlementBreakdown({
      maxBudgetCents: 50_000,
      agreedAmountCents: 50_000,
    });

    expect(res.savingsCents).toBe(0);
    expect(res.agentCommissionCents).toBe(0);
    expect(res.clientRefundCents).toBe(0);
    expect(res.freelancerPayoutCents).toBe(50_000);
  });

  it("rejects agreed amount exceeding max budget", () => {
    expect(() =>
      calculateSettlementBreakdown({
        maxBudgetCents: 50_000,
        agreedAmountCents: 50_001,
      })
    ).toThrow(/exceed max budget/i);
  });

  it("rejects non-integer, zero, or negative cent amounts", () => {
    expect(() =>
      calculateSettlementBreakdown({ maxBudgetCents: 100.5, agreedAmountCents: 50 })
    ).toThrow();
    expect(() =>
      calculateSettlementBreakdown({ maxBudgetCents: 1000, agreedAmountCents: 0 })
    ).toThrow();
    expect(() =>
      calculateSettlementBreakdown({ maxBudgetCents: -100, agreedAmountCents: 50 })
    ).toThrow();
  });

  it("formats integer cents cleanly", () => {
    expect(formatCents(120_000)).toBe("$1,200.00");
    expect(formatCents(95)).toBe("$0.95");
  });
});
