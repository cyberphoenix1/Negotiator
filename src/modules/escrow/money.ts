export const DEFAULT_COMMISSION_BPS = 1000; // Static 10% commission on savings

export interface SettlementBreakdownInput {
  maxBudgetCents: number;
  agreedAmountCents: number;
  commissionBps?: number;
}

export interface SettlementBreakdown {
  maxBudgetCents: number;
  agreedAmountCents: number;
  freelancerPayoutCents: number;
  savingsCents: number;
  commissionBps: number;
  agentCommissionCents: number;
  clientRefundCents: number;
}

/**
 * Validates that a value is a safe non-negative integer cent amount.
 */
export function assertValidCents(value: number, label = "amount"): void {
  if (!Number.isInteger(value) || !Number.isSafeInteger(value) || value < 0) {
    throw new Error(`Invalid ${label}: must be a non-negative integer in cents (got ${value})`);
  }
}

/**
 * Validates that a value is a strictly positive integer cent amount.
 */
export function assertPositiveCents(value: number, label = "amount"): void {
  if (!Number.isInteger(value) || !Number.isSafeInteger(value) || value <= 0) {
    throw new Error(`Invalid ${label}: must be a positive integer in cents (got ${value})`);
  }
}

/**
 * Computes deterministic integer-cent settlement breakdown:
 *   Savings = ClientBudget - FreelancerPayment
 *   AgentCommission = floor(Savings * commissionBps / 10000)
 *   ClientRefund = Savings - AgentCommission
 *   Freelancer receives full agreedAmountCents.
 */
export function calculateSettlementBreakdown(
  input: SettlementBreakdownInput
): SettlementBreakdown {
  const commissionBps = input.commissionBps ?? DEFAULT_COMMISSION_BPS;

  assertPositiveCents(input.maxBudgetCents, "maxBudgetCents");
  assertPositiveCents(input.agreedAmountCents, "agreedAmountCents");
  if (!Number.isInteger(commissionBps) || commissionBps < 0 || commissionBps > 10000) {
    throw new Error(`Invalid commissionBps: must be 0..10000 (got ${commissionBps})`);
  }
  if (input.agreedAmountCents > input.maxBudgetCents) {
    throw new Error(
      `Agreed amount (${input.agreedAmountCents}) cannot exceed max budget (${input.maxBudgetCents})`
    );
  }

  const savingsCents = input.maxBudgetCents - input.agreedAmountCents;
  const agentCommissionCents = Math.floor((savingsCents * commissionBps) / 10000);
  const clientRefundCents = savingsCents - agentCommissionCents;

  return {
    maxBudgetCents: input.maxBudgetCents,
    agreedAmountCents: input.agreedAmountCents,
    freelancerPayoutCents: input.agreedAmountCents,
    savingsCents,
    commissionBps,
    agentCommissionCents,
    clientRefundCents,
  };
}

export function formatCents(cents: number): string {
  const sign = cents < 0 ? "-" : "";
  const abs = Math.abs(cents);
  return `${sign}$${(abs / 100).toLocaleString("en-US", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;
}

/**
 * Converts integer USD cents (10^-2) into an on-chain token's smallest integer unit
 * (e.g., 6-decimal stablecoin = 10^4 per cent; 8-decimal BTC satoshis = 10^6 per cent when pegged).
 * Uses BigInt arithmetic to avoid floating-point precision loss.
 */
export function centsToSmallestUnit(cents: number, tokenDecimals: number): bigint {
  assertValidCents(cents, "cents");
  if (!Number.isInteger(tokenDecimals) || tokenDecimals < 0 || tokenDecimals > 18) {
    throw new Error(`Invalid tokenDecimals: must be 0..18 (got ${tokenDecimals})`);
  }
  const c = BigInt(cents);
  if (tokenDecimals >= 2) {
    return c * 10n ** BigInt(tokenDecimals - 2);
  }
  const divisor = 10n ** BigInt(2 - tokenDecimals);
  return c / divisor;
}

/**
 * Converts an on-chain token's smallest integer unit back to integer USD cents.
 */
export function smallestUnitToCents(units: bigint, tokenDecimals: number): number {
  if (units < 0n) {
    throw new Error("Token units must be non-negative.");
  }
  if (!Number.isInteger(tokenDecimals) || tokenDecimals < 0 || tokenDecimals > 18) {
    throw new Error(`Invalid tokenDecimals: must be 0..18 (got ${tokenDecimals})`);
  }
  let centsBig: bigint;
  if (tokenDecimals >= 2) {
    centsBig = units / 10n ** BigInt(tokenDecimals - 2);
  } else {
    centsBig = units * 10n ** BigInt(2 - tokenDecimals);
  }
  if (centsBig > BigInt(Number.MAX_SAFE_INTEGER)) {
    throw new Error("Converted cent value exceeds MAX_SAFE_INTEGER.");
  }
  return Number(centsBig);
}
