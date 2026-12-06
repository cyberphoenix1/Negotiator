import fs from "fs";
import path from "path";
import {
  EscrowOperationType,
  Prisma,
  type EscrowOperation,
  type LedgerEntry,
} from "@prisma/client";
import {
  decodeFunctionResult,
  encodeFunctionData,
  keccak256,
  toBytes,
  type Abi,
} from "viem";
import {
  TachiClient,
  buildCallTx,
  evmTxHash,
  maxGasFeeSats,
  signEVMTx,
  MAX_GAS_PER_EVM_CALL,
  MIN_GAS_PRICE,
  type EVMReceipt,
} from "@tachibtc/tachi-sdk-ts";
import { prisma } from "@/lib/db";
import {
  assertPositiveCents,
  assertValidCents,
  calculateSettlementBreakdown,
  centsToSmallestUnit,
  DEFAULT_COMMISSION_BPS,
  smallestUnitToCents,
} from "./money";
import { getTachiWalletIdentity, type TachiRole } from "./tachi-crypto";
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
import { SimulatedEscrowProvider } from "./simulated-provider";

const ONCHAIN_STATE_NAMES = [
  "NONE",
  "FUNDED",
  "AGREED",
  "SUBMITTED",
  "APPROVED",
  "SETTLED",
  "DISPUTED",
  "CANCELLED",
] as const;

export type OnChainDealStateName = (typeof ONCHAIN_STATE_NAMES)[number];

interface LoadedContractArtifacts {
  MockUSD: { abi: Abi };
  BidPilotEscrow: { abi: Abi };
}

function loadArtifacts(): LoadedContractArtifacts {
  const p = path.join(process.cwd(), "contracts", "artifacts-export", "contracts.json");
  if (!fs.existsSync(p)) {
    throw new Error(
      "Missing contracts/artifacts-export/contracts.json. Run: cd contracts && npm run export"
    );
  }
  return JSON.parse(fs.readFileSync(p, "utf8")) as LoadedContractArtifacts;
}

export function getTachiAddresses(): { mockUsd: `0x${string}`; escrow: `0x${string}` } {
  let mockUsd = process.env.TACHI_MOCKUSD_ADDRESS?.trim();
  let escrow = process.env.TACHI_ESCROW_ADDRESS?.trim();

  if (!mockUsd || !escrow) {
    const depPath = path.join(process.cwd(), "docs", "signet", "deployment.json");
    if (fs.existsSync(depPath)) {
      const dep = JSON.parse(fs.readFileSync(depPath, "utf8"));
      mockUsd = mockUsd || dep.contracts?.MockUSD?.address;
      escrow = escrow || dep.contracts?.BidPilotEscrow?.address;
    }
  }

  if (!mockUsd || !escrow) {
    throw new Error(
      "TACHI_MOCKUSD_ADDRESS and TACHI_ESCROW_ADDRESS must be set (or deploy via scripts/tachi-deploy.ts)."
    );
  }
  return {
    mockUsd: mockUsd as `0x${string}`,
    escrow: escrow as `0x${string}`,
  };
}

export function transactionIdToDealId(transactionId: string): `0x${string}` {
  return keccak256(toBytes(transactionId));
}

export function normalizeBytes32Hash(hashHex: string): `0x${string}` {
  const clean = hashHex.replace(/^0x/i, "");
  if (!/^[0-9a-fA-F]{64}$/.test(clean)) {
    throw new Error(`Expected 32-byte hex hash, got "${hashHex}"`);
  }
  return `0x${clean.toLowerCase()}`;
}

export class TachiEscrowProvider implements EscrowProvider {
  readonly isSimulated = false;
  readonly providerName = "Tachi / Bitcoin Signet (MockUSD Test Token)";

  // Local wallet/ledger display helpers delegate to internal DB records while money moves on-chain
  private readonly ledgerHelper = new SimulatedEscrowProvider();

  private getClient(): TachiClient {
    const rpcUrl = process.env.TACHI_RPC_URL?.trim() || "https://rpc-signet.tachibtc.com";
    return new TachiClient({ baseUrl: rpcUrl, timeoutMs: 30_000 });
  }

  async readOnChainDeal(transactionId: string): Promise<{
    dealId: `0x${string}`;
    state: OnChainDealStateName;
    budgetCents: number;
    priceCents: number;
    client: string;
    freelancer: string;
    agreementHash: string;
  }> {
    const client = this.getClient();
    const { escrow } = getTachiAddresses();
    const { BidPilotEscrow } = loadArtifacts();
    const dealId = transactionIdToDealId(transactionId);

    const data = encodeFunctionData({
      abi: BidPilotEscrow.abi,
      functionName: "deals",
      args: [dealId],
    });
    const res = await client.evmCall({ to: escrow, data });
    if (res.status !== 1 || !res.return_data) {
      throw new Error(`Failed to read on-chain deal ${dealId}: ${res.error ?? "unknown"}`);
    }

    const decoded = decodeFunctionResult({
      abi: BidPilotEscrow.abi,
      functionName: "deals",
      data: res.return_data as `0x${string}`,
    }) as [
      string, // client
      string, // freelancer
      bigint, // budget
      bigint, // price
      number, // commissionBps
      bigint, // submittedAt
      bigint, // reviewWindowSeconds
      string, // agreementHash
      string, // deliveryHash
      number // state
    ];

    const stateIdx = Number(decoded[9]);
    return {
      dealId,
      state: ONCHAIN_STATE_NAMES[stateIdx] ?? "NONE",
      budgetCents: smallestUnitToCents(decoded[2], 6),
      priceCents: smallestUnitToCents(decoded[3], 6),
      client: decoded[0],
      freelancer: decoded[1],
      agreementHash: decoded[7],
    };
  }

  private async sendCall(
    role: TachiRole,
    to: `0x${string}`,
    data: `0x${string}`,
    pollTimeoutMs = 30_000
  ): Promise<{ txHash: string; receipt: EVMReceipt | null }> {
    const client = this.getClient();
    const signerWallet = getTachiWalletIdentity(role);

    const sim = await client.evmCall({ from: signerWallet.evmAddress, to, data });
    if (sim.status === 0) {
      throw new Error(`Tachi evmCall simulation reverted: ${sim.error ?? "revert"}`);
    }

    const estimated = BigInt(Math.ceil((sim.gas_used || 150_000) * 1.3));
    const gasLimit = estimated > MAX_GAS_PER_EVM_CALL ? MAX_GAS_PER_EVM_CALL : estimated;

    const { vtxos } = await client.getAddressVtxos(signerWallet.pubKeyHex, false);
    const spendable = vtxos
      .filter((v) => !v.spent && !v.locked)
      .sort((a, b) => b.amount - a.amount);

    if (spendable.length === 0) {
      throw new Error(
        `Tachi ${role} wallet (${signerWallet.taprootAddress}) has 0 spendable VTXOs for gas.`
      );
    }

    const nonce = await client.getEvmNonce(signerWallet.pubKeyHex);
    const gasPrice = MIN_GAS_PRICE;
    const maxFee = maxGasFeeSats({ gasLimit, gasPrice });
    const selected = spendable[0];
    if (BigInt(selected.amount) < maxFee) {
      throw new Error(
        `Tachi ${role} VTXO (${selected.amount} sats) < maxGasFeeSats (${maxFee} sats).`
      );
    }

    const change = BigInt(selected.amount) - maxFee;
    const unsigned = buildCallTx({
      inputs: [selected.id],
      outputs: change > 0n ? [{ owner: signerWallet.pubKeyHex, amount: change }] : [],
      pubKey: signerWallet.pubKeyHex,
      nonce,
      gasLimit,
      gasPrice,
      to,
      data,
    });

    const signed = await signEVMTx(unsigned, signerWallet.signer);
    const txHash = await evmTxHash(signed);
    await client.sendEvmTx(signed);

    const start = Date.now();
    while (Date.now() - start < pollTimeoutMs) {
      try {
        const receipt = await client.getEvmReceipt(txHash);
        if (receipt) return { txHash, receipt };
      } catch {
        // Not committed yet
      }
      await new Promise((r) => setTimeout(r, 1500));
    }
    return { txHash, receipt: null };
  }

  private async runIdempotent(
    transactionId: string,
    operation: EscrowOperationType,
    expectedOnChainStates: OnChainDealStateName[],
    fn: () => Promise<EscrowOpResult>,
    tx?: Prisma.TransactionClient
  ): Promise<EscrowOpResult> {
    const db = tx ?? prisma;
    const existing = await db.escrowOperation.findUnique({
      where: { transactionId_operation: { transactionId, operation } },
    });
    if (existing && existing.status === "CONFIRMED" && existing.resultJson) {
      return existing.resultJson as unknown as EscrowOpResult;
    }

    // Also check on-chain state before resending in case a previous tx landed before DB save
    const onChain = await this.readOnChainDeal(transactionId);
    if (expectedOnChainStates.includes(onChain.state)) {
      const recovered: EscrowOpResult = {
        success: true,
        txRef: existing?.txRef ?? null,
        status: "CONFIRMED",
        isSimulated: false,
      };
      await db.escrowOperation.upsert({
        where: { transactionId_operation: { transactionId, operation } },
        create: {
          transactionId,
          operation,
          status: "CONFIRMED",
          txRef: recovered.txRef,
          isSimulated: false,
          resultJson: recovered as unknown as Prisma.InputJsonValue,
        },
        update: {
          status: "CONFIRMED",
          resultJson: recovered as unknown as Prisma.InputJsonValue,
        },
      });
      return recovered;
    }

    const res = await fn();
    await db.escrowOperation.upsert({
      where: { transactionId_operation: { transactionId, operation } },
      create: {
        transactionId,
        operation,
        status: res.status,
        txRef: res.txRef,
        isSimulated: false,
        resultJson: res as unknown as Prisma.InputJsonValue,
      },
      update: {
        status: res.status,
        txRef: res.txRef,
        resultJson: res as unknown as Prisma.InputJsonValue,
      },
    });

    await db.transaction.update({
      where: { id: transactionId },
      data: {
        txRef: res.txRef ?? undefined,
        onChainDealId: onChain.dealId,
        onChainState: res.status === "CONFIRMED" ? expectedOnChainStates[0] : onChain.state,
        lastReconciledAt: new Date(),
      },
    });

    return res;
  }

  async fund(params: FundEscrowParams): Promise<EscrowOpResult> {
    if (!params.commissionAcknowledged) {
      throw new Error("Commission must be acknowledged before funding on-chain escrow.");
    }
    assertPositiveCents(params.amountCents, "fund amountCents");

    return this.runIdempotent(
      params.transactionId,
      EscrowOperationType.FUND,
      ["FUNDED", "AGREED", "SUBMITTED", "APPROVED", "SETTLED"],
      async () => {
        const { mockUsd, escrow } = getTachiAddresses();
        const { MockUSD, BidPilotEscrow } = loadArtifacts();
        const clientWallet = getTachiWalletIdentity("client");
        const dealId = transactionIdToDealId(params.transactionId);
        const amountUnits = centsToSmallestUnit(params.amountCents, 6);

        // 1. Mint MockUSD test tokens to demo client if balance < amountUnits
        const balCall = encodeFunctionData({
          abi: MockUSD.abi,
          functionName: "balanceOf",
          args: [clientWallet.evmAddress],
        });
        const balRes = await this.getClient().evmCall({ to: mockUsd, data: balCall });
        const currentBal = decodeFunctionResult({
          abi: MockUSD.abi,
          functionName: "balanceOf",
          data: balRes.return_data as `0x${string}`,
        }) as bigint;

        if (currentBal < amountUnits) {
          const mintData = encodeFunctionData({
            abi: MockUSD.abi,
            functionName: "faucetMint",
            args: [clientWallet.evmAddress, amountUnits - currentBal],
          });
          const mintTx = await this.sendCall("client", mockUsd, mintData);
          if (mintTx.receipt?.status !== 1) {
            return {
              success: false,
              txRef: mintTx.txHash,
              status: mintTx.receipt ? "FAILED" : "PENDING",
              isSimulated: false,
              error: "MockUSD faucetMint did not confirm.",
            };
          }
        }

        // 2. Approve BidPilotEscrow
        const approveData = encodeFunctionData({
          abi: MockUSD.abi,
          functionName: "approve",
          args: [escrow, amountUnits],
        });
        const approveTx = await this.sendCall("client", mockUsd, approveData);
        if (approveTx.receipt?.status !== 1) {
          return {
            success: false,
            txRef: approveTx.txHash,
            status: approveTx.receipt ? "FAILED" : "PENDING",
            isSimulated: false,
            error: "MockUSD approve did not confirm.",
          };
        }

        // 3. Call BidPilotEscrow.fund
        const fundData = encodeFunctionData({
          abi: BidPilotEscrow.abi,
          functionName: "fund",
          args: [dealId, amountUnits, DEFAULT_COMMISSION_BPS, 300n],
        });
        const { txHash, receipt } = await this.sendCall("client", escrow, fundData);
        if (!receipt) {
          return { success: false, txRef: txHash, status: "PENDING", isSimulated: false };
        }
        return {
          success: receipt.status === 1,
          txRef: txHash,
          status: receipt.status === 1 ? "CONFIRMED" : "FAILED",
          isSimulated: false,
          error: receipt.error,
        };
      },
      params.tx
    );
  }

  async reserve(params: ReserveEscrowParams): Promise<EscrowOpResult> {
    assertPositiveCents(params.agreedAmountCents, "agreedAmountCents");
    assertPositiveCents(params.maxBudgetCents, "maxBudgetCents");

    // App-code spending cap check before sending any tx
    if (params.agreedAmountCents > params.maxBudgetCents) {
      throw new Error(
        `App spending cap blocked reserve: agreed ${params.agreedAmountCents} > budget ${params.maxBudgetCents}`
      );
    }

    return this.runIdempotent(
      params.transactionId,
      EscrowOperationType.RESERVE,
      ["AGREED", "SUBMITTED", "APPROVED", "SETTLED"],
      async () => {
        const { escrow } = getTachiAddresses();
        const { BidPilotEscrow } = loadArtifacts();
        const freelancerWallet = getTachiWalletIdentity("freelancer");
        const dealId = transactionIdToDealId(params.transactionId);

        const agreement = await (params.tx ?? prisma).agreement.findUnique({
          where: { transactionId: params.transactionId },
          select: { sha256Hash: true },
        });
        if (!agreement) {
          throw new Error("Agreement hash missing when calling bindAgreement.");
        }

        const priceUnits = centsToSmallestUnit(params.agreedAmountCents, 6);
        const agreementHash = normalizeBytes32Hash(agreement.sha256Hash);

        const bindData = encodeFunctionData({
          abi: BidPilotEscrow.abi,
          functionName: "bindAgreement",
          args: [dealId, freelancerWallet.evmAddress, priceUnits, agreementHash],
        });

        const { txHash, receipt } = await this.sendCall("agent", escrow, bindData);
        if (!receipt) {
          return { success: false, txRef: txHash, status: "PENDING", isSimulated: false };
        }
        return {
          success: receipt.status === 1,
          txRef: txHash,
          status: receipt.status === 1 ? "CONFIRMED" : "FAILED",
          isSimulated: false,
          error: receipt.error,
        };
      },
      params.tx
    );
  }

  async markSubmitted(transactionId: string, deliveryHashHex: string): Promise<EscrowOpResult> {
    const { escrow } = getTachiAddresses();
    const { BidPilotEscrow } = loadArtifacts();
    const dealId = transactionIdToDealId(transactionId);
    const deliveryHash = normalizeBytes32Hash(deliveryHashHex);

    const data = encodeFunctionData({
      abi: BidPilotEscrow.abi,
      functionName: "markSubmitted",
      args: [dealId, deliveryHash],
    });
    const { txHash, receipt } = await this.sendCall("freelancer", escrow, data);
    if (!receipt) {
      return { success: false, txRef: txHash, status: "PENDING", isSimulated: false };
    }
    return {
      success: receipt.status === 1,
      txRef: txHash,
      status: receipt.status === 1 ? "CONFIRMED" : "FAILED",
      isSimulated: false,
      error: receipt.error,
    };
  }

  async approve(transactionId: string): Promise<EscrowOpResult> {
    const { escrow } = getTachiAddresses();
    const { BidPilotEscrow } = loadArtifacts();
    const dealId = transactionIdToDealId(transactionId);

    const data = encodeFunctionData({
      abi: BidPilotEscrow.abi,
      functionName: "approve",
      args: [dealId],
    });
    const { txHash, receipt } = await this.sendCall("client", escrow, data);
    if (!receipt) {
      return { success: false, txRef: txHash, status: "PENDING", isSimulated: false };
    }
    return {
      success: receipt.status === 1,
      txRef: txHash,
      status: receipt.status === 1 ? "CONFIRMED" : "FAILED",
      isSimulated: false,
      error: receipt.error,
    };
  }

  async settle(params: SettleEscrowParams): Promise<EscrowOpResult> {
    const breakdown = calculateSettlementBreakdown({
      maxBudgetCents: params.maxBudgetCents,
      agreedAmountCents: params.agreedAmountCents,
      commissionBps: params.commissionBps ?? DEFAULT_COMMISSION_BPS,
    });

    return this.runIdempotent(
      params.transactionId,
      EscrowOperationType.SETTLE,
      ["SETTLED"],
      async () => {
        const { escrow } = getTachiAddresses();
        const { BidPilotEscrow } = loadArtifacts();
        const dealId = transactionIdToDealId(params.transactionId);

        const data = encodeFunctionData({
          abi: BidPilotEscrow.abi,
          functionName: "settle",
          args: [dealId],
        });
        const { txHash, receipt } = await this.sendCall("client", escrow, data);
        if (!receipt) {
          return { success: false, txRef: txHash, status: "PENDING", isSimulated: false, breakdown };
        }
        return {
          success: receipt.status === 1,
          txRef: txHash,
          status: receipt.status === 1 ? "CONFIRMED" : "FAILED",
          isSimulated: false,
          breakdown,
          error: receipt.error,
        };
      },
      params.tx
    );
  }

  async refund(params: RefundEscrowParams): Promise<EscrowOpResult> {
    if (params.hasLockedAgreement && !params.isDisputeResolution) {
      throw new Error("Cannot refund after agreement is locked on-chain.");
    }

    return this.runIdempotent(
      params.transactionId,
      EscrowOperationType.REFUND,
      ["CANCELLED"],
      async () => {
        const { escrow } = getTachiAddresses();
        const { BidPilotEscrow } = loadArtifacts();
        const dealId = transactionIdToDealId(params.transactionId);

        const data = encodeFunctionData({
          abi: BidPilotEscrow.abi,
          functionName: "cancel",
          args: [dealId],
        });
        const { txHash, receipt } = await this.sendCall("client", escrow, data);
        if (!receipt) {
          return { success: false, txRef: txHash, status: "PENDING", isSimulated: false };
        }
        return {
          success: receipt.status === 1,
          txRef: txHash,
          status: receipt.status === 1 ? "CONFIRMED" : "FAILED",
          isSimulated: false,
          error: receipt.error,
        };
      },
      params.tx
    );
  }

  async hold(params: HoldEscrowParams): Promise<EscrowOpResult> {
    return this.runIdempotent(
      params.transactionId,
      EscrowOperationType.HOLD,
      ["DISPUTED"],
      async () => {
        const { escrow } = getTachiAddresses();
        const { BidPilotEscrow } = loadArtifacts();
        const dealId = transactionIdToDealId(params.transactionId);

        const data = encodeFunctionData({
          abi: BidPilotEscrow.abi,
          functionName: "dispute",
          args: [dealId],
        });
        const { txHash, receipt } = await this.sendCall("client", escrow, data);
        if (!receipt) {
          return { success: false, txRef: txHash, status: "PENDING", isSimulated: false };
        }
        return {
          success: receipt.status === 1,
          txRef: txHash,
          status: receipt.status === 1 ? "CONFIRMED" : "FAILED",
          isSimulated: false,
          error: receipt.error,
        };
      },
      params.tx
    );
  }

  async resolveDisputeSplit(params: DisputeResolveEscrowParams): Promise<EscrowOpResult> {
    assertValidCents(params.freelancerPayoutCents, "freelancerPayoutCents");
    assertValidCents(params.clientRefundCents, "clientRefundCents");

    return this.runIdempotent(
      params.transactionId,
      EscrowOperationType.DISPUTE_RESOLVE,
      ["SETTLED"],
      async () => {
        const { escrow } = getTachiAddresses();
        const { BidPilotEscrow } = loadArtifacts();
        const dealId = transactionIdToDealId(params.transactionId);

        const toFreelancer = centsToSmallestUnit(params.freelancerPayoutCents, 6);
        const toClient = centsToSmallestUnit(params.clientRefundCents, 6);

        const data = encodeFunctionData({
          abi: BidPilotEscrow.abi,
          functionName: "resolveDispute",
          args: [dealId, toFreelancer, toClient],
        });
        const { txHash, receipt } = await this.sendCall("arbiter", escrow, data);
        if (!receipt) {
          return { success: false, txRef: txHash, status: "PENDING", isSimulated: false };
        }
        return {
          success: receipt.status === 1,
          txRef: txHash,
          status: receipt.status === 1 ? "CONFIRMED" : "FAILED",
          isSimulated: false,
          error: receipt.error,
        };
      },
      params.tx
    );
  }

  /**
   * Reads on-chain deal state and compares against DB Transaction.state, flagging mismatches.
   */
  async reconcileDeal(transactionId: string) {
    const txn = await prisma.transaction.findUniqueOrThrow({
      where: { id: transactionId },
      select: { id: true, state: true },
    });
    const onChain = await this.readOnChainDeal(transactionId);
    await prisma.transaction.update({
      where: { id: transactionId },
      data: {
        onChainDealId: onChain.dealId,
        onChainState: onChain.state,
        lastReconciledAt: new Date(),
      },
    });
    const expectedMap: Record<string, OnChainDealStateName[]> = {
      CREATED: ["NONE"],
      FUNDED: ["FUNDED"],
      PUBLISHED: ["FUNDED"],
      NEGOTIATING: ["FUNDED"],
      AGREED: ["AGREED"],
      IN_PROGRESS: ["AGREED"],
      SUBMITTED: ["SUBMITTED"],
      EVALUATING: ["SUBMITTED"],
      AWAITING_CLIENT_REVIEW: ["SUBMITTED"],
      APPROVED: ["APPROVED"],
      SETTLED: ["SETTLED"],
      DISPUTED: ["DISPUTED"],
      CANCELLED: ["CANCELLED"],
    };
    const allowed = expectedMap[txn.state] ?? [];
    return {
      matched: allowed.includes(onChain.state),
      dbState: txn.state,
      onChainState: onChain.state,
      dealId: onChain.dealId,
    };
  }

  // Wallet & ledger view helpers
  async ensureUserWallet(params: WalletInitParams) {
    return this.ledgerHelper.ensureUserWallet(params);
  }
  async getWalletBalanceCents(userId: string, accountType: "CLIENT_WALLET" | "FREELANCER_WALLET") {
    return this.ledgerHelper.getWalletBalanceCents(userId, accountType);
  }
  async topUpClientWallet(params: {
    userId: string;
    label: string;
    amountCents: number;
    description?: string;
    tx?: Prisma.TransactionClient;
  }) {
    return this.ledgerHelper.topUpClientWallet(params);
  }
  async getTransactionLedgerEntries(transactionId: string): Promise<LedgerEntry[]> {
    return this.ledgerHelper.getTransactionLedgerEntries(transactionId);
  }
  async getTransactionEscrowOperations(transactionId: string): Promise<EscrowOperation[]> {
    return this.ledgerHelper.getTransactionEscrowOperations(transactionId);
  }
  async getRecentUserLedgerEntries(
    userId: string,
    accountType: "CLIENT_WALLET" | "FREELANCER_WALLET",
    limit = 6
  ): Promise<LedgerEntry[]> {
    return this.ledgerHelper.getRecentUserLedgerEntries(userId, accountType, limit);
  }
  async hasFundedTransaction(transactionId: string, tx?: Prisma.TransactionClient) {
    return this.ledgerHelper.hasFundedTransaction(transactionId, tx);
  }
}
