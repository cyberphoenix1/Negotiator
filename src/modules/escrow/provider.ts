import type { EscrowOperation, LedgerEntry, Prisma } from "@prisma/client";
import type { SettlementBreakdown } from "./money";

export type EscrowOpStatus = "CONFIRMED" | "PENDING" | "FAILED";

export interface EscrowContextOptions {
  tx?: Prisma.TransactionClient;
}

export interface FundEscrowParams extends EscrowContextOptions {
  transactionId: string;
  clientId: string;
  amountCents: number;
  commissionAcknowledged: boolean;
  description?: string;
}

export interface ReserveEscrowParams extends EscrowContextOptions {
  transactionId: string;
  agreedAmountCents: number;
  maxBudgetCents: number;
  description?: string;
}

export interface SettleEscrowParams extends EscrowContextOptions {
  transactionId: string;
  clientId: string;
  freelancerId: string;
  maxBudgetCents: number;
  agreedAmountCents: number;
  commissionBps?: number;
  description?: string;
}

export interface RefundEscrowParams extends EscrowContextOptions {
  transactionId: string;
  clientId: string;
  amountCents: number;
  hasLockedAgreement: boolean;
  isDisputeResolution?: boolean;
  description?: string;
}

export interface HoldEscrowParams extends EscrowContextOptions {
  transactionId: string;
  amountCents: number;
  reason: string;
}

export interface DisputeResolveEscrowParams extends EscrowContextOptions {
  transactionId: string;
  clientId: string;
  freelancerId: string;
  maxBudgetCents: number;
  freelancerPayoutCents: number;
  clientRefundCents: number;
  payCommission: boolean;
  commissionBps?: number;
  description?: string;
}

export interface EscrowOpResult {
  success: boolean;
  txRef: string | null;
  status: EscrowOpStatus;
  isSimulated: boolean;
  ledgerEntryIds?: string[];
  breakdown?: SettlementBreakdown;
  error?: string;
}

export interface WalletInitParams extends EscrowContextOptions {
  userId: string;
  accountType: "CLIENT_WALLET" | "FREELANCER_WALLET";
  label: string;
  initialBalanceCents?: number;
}

/**
 * Single provider-agnostic Escrow interface.
 * All ledger/escrow reads and writes must go through an EscrowProvider implementation.
 */
export interface EscrowProvider {
  readonly isSimulated: boolean;
  readonly providerName: string;

  fund(params: FundEscrowParams): Promise<EscrowOpResult>;
  reserve(params: ReserveEscrowParams): Promise<EscrowOpResult>;
  settle(params: SettleEscrowParams): Promise<EscrowOpResult>;
  refund(params: RefundEscrowParams): Promise<EscrowOpResult>;
  hold(params: HoldEscrowParams): Promise<EscrowOpResult>;
  resolveDisputeSplit(params: DisputeResolveEscrowParams): Promise<EscrowOpResult>;

  // Wallet & ledger queries/helpers encapsulated behind the provider
  ensureUserWallet(params: WalletInitParams): Promise<{ id: string; balanceCents: number }>;
  getWalletBalanceCents(
    userId: string,
    accountType: "CLIENT_WALLET" | "FREELANCER_WALLET"
  ): Promise<number>;
  topUpClientWallet(params: {
    userId: string;
    label: string;
    amountCents: number;
    description?: string;
    tx?: Prisma.TransactionClient;
  }): Promise<{ balanceCents: number; txRef: string | null }>;
  getTransactionLedgerEntries(transactionId: string): Promise<LedgerEntry[]>;
  getTransactionEscrowOperations(transactionId: string): Promise<EscrowOperation[]>;
  getRecentUserLedgerEntries(
    userId: string,
    accountType: "CLIENT_WALLET" | "FREELANCER_WALLET",
    limit?: number
  ): Promise<LedgerEntry[]>;
  hasFundedTransaction(transactionId: string, tx?: Prisma.TransactionClient): Promise<boolean>;
}
