import fs from "fs";
import path from "path";
import { encodeFunctionData, keccak256, toBytes, type Abi } from "viem";
import {
  TachiClient,
  buildCallTx,
  evmTxHash,
  maxGasFeeSats,
  signEVMTx,
  MAX_GAS_PER_EVM_CALL,
  MIN_GAS_PRICE,
} from "@tachibtc/tachi-sdk-ts";
import { getTachiWalletIdentity, type TachiRole } from "../src/modules/escrow/tachi-crypto";
import { getTachiAddresses } from "../src/modules/escrow/tachi-provider";
import { centsToSmallestUnit } from "../src/modules/escrow/money";

interface TxRecord {
  step: string;
  functionName: string;
  signerRole: TachiRole;
  txHash: string;
  status: number;
  gasUsed: number;
  explorerUrl: string;
  note?: string;
}

async function sendAndWait(
  client: TachiClient,
  role: TachiRole,
  to: `0x${string}`,
  data: `0x${string}`,
  explorerBase: string,
  step: string,
  functionName: string,
  note?: string
): Promise<TxRecord> {
  const wallet = getTachiWalletIdentity(role);
  const sim = await client.evmCall({ from: wallet.evmAddress, to, data });
  const estimated = BigInt(Math.ceil((sim.gas_used || 150_000) * 1.3));
  const gasLimit = estimated > MAX_GAS_PER_EVM_CALL ? MAX_GAS_PER_EVM_CALL : estimated;

  const { vtxos } = await client.getAddressVtxos(wallet.pubKeyHex, false);
  const spendable = vtxos.filter((v) => !v.spent && !v.locked).sort((a, b) => b.amount - a.amount);
  if (spendable.length === 0) {
    throw new Error(`${role} (${wallet.taprootAddress}) has 0 spendable VTXOs.`);
  }

  const nonce = await client.getEvmNonce(wallet.pubKeyHex);
  const gasPrice = MIN_GAS_PRICE;
  const maxFee = maxGasFeeSats({ gasLimit, gasPrice });
  const selected = spendable[0];
  const change = BigInt(selected.amount) - maxFee;

  const unsigned = buildCallTx({
    inputs: [selected.id],
    outputs: change > 0n ? [{ owner: wallet.pubKeyHex, amount: change }] : [],
    pubKey: wallet.pubKeyHex,
    nonce,
    gasLimit,
    gasPrice,
    to,
    data,
  });
  const signed = await signEVMTx(unsigned, wallet.signer);
  const txHash = await evmTxHash(signed);
  await client.sendEvmTx(signed);

  for (let i = 0; i < 30; i++) {
    try {
      const receipt = await client.getEvmReceipt(txHash);
      if (receipt) {
        return {
          step,
          functionName,
          signerRole: role,
          txHash,
          status: receipt.status,
          gasUsed: receipt.gas_used,
          explorerUrl: `${explorerBase}/tx/${txHash}`,
          note,
        };
      }
    } catch {
      // pending
    }
    await new Promise((r) => setTimeout(r, 2000));
  }
  throw new Error(`Timeout waiting for ${step} (${txHash})`);
}

async function main() {
  const rpcUrl = process.env.TACHI_RPC_URL?.trim() || "https://rpc-signet.tachibtc.com";
  const explorerBase = (process.env.TACHI_EXPLORER_URL?.trim() || "https://signet.tachibtcscan.com").replace(/\/$/, "");
  const client = new TachiClient({ baseUrl: rpcUrl });

  const { mockUsd, escrow } = getTachiAddresses();
  const artifacts = JSON.parse(
    fs.readFileSync(path.join(process.cwd(), "contracts", "artifacts-export", "contracts.json"), "utf8")
  ) as { MockUSD: { abi: Abi }; BidPilotEscrow: { abi: Abi } };

  const clientW = getTachiWalletIdentity("client");
  const freelancerW = getTachiWalletIdentity("freelancer");

  const txs: TxRecord[] = [];
  const budget = centsToSmallestUnit(100_000, 6); // $1,000.00
  const price = centsToSmallestUnit(70_000, 6); // $700.00
  const agreementHash = keccak256(toBytes(`agreement-e2e-${Date.now()}`));
  const deliveryHash = keccak256(toBytes(`delivery-e2e-${Date.now()}`));
  const dealHappy = keccak256(toBytes(`deal-happy-${Date.now()}`));
  const dealPolicy = keccak256(toBytes(`deal-policy-${Date.now()}`));
  const dealDispute = keccak256(toBytes(`deal-dispute-${Date.now()}`));

  // 1. Mint & Approve MockUSD for all 3 demo deals
  txs.push(
    await sendAndWait(
      client,
      "client",
      mockUsd,
      encodeFunctionData({
        abi: artifacts.MockUSD.abi,
        functionName: "faucetMint",
        args: [clientW.evmAddress, budget * 3n],
      }),
      explorerBase,
      "1. Mint MockUSD test tokens",
      "MockUSD.faucetMint"
    )
  );

  txs.push(
    await sendAndWait(
      client,
      "client",
      mockUsd,
      encodeFunctionData({
        abi: artifacts.MockUSD.abi,
        functionName: "approve",
        args: [escrow, budget * 3n],
      }),
      explorerBase,
      "2. Approve BidPilotEscrow",
      "MockUSD.approve"
    )
  );

  // 2. Happy path: fund -> bindAgreement -> markSubmitted -> approve -> settle
  txs.push(
    await sendAndWait(
      client,
      "client",
      escrow,
      encodeFunctionData({
        abi: artifacts.BidPilotEscrow.abi,
        functionName: "fund",
        args: [dealHappy, budget, 1000, 60n],
      }),
      explorerBase,
      "3. Happy path: Fund escrow",
      "BidPilotEscrow.fund"
    )
  );

  txs.push(
    await sendAndWait(
      client,
      "agent",
      escrow,
      encodeFunctionData({
        abi: artifacts.BidPilotEscrow.abi,
        functionName: "bindAgreement",
        args: [dealHappy, freelancerW.evmAddress, price, agreementHash],
      }),
      explorerBase,
      "4. Happy path: Agent binds agreement",
      "BidPilotEscrow.bindAgreement"
    )
  );

  txs.push(
    await sendAndWait(
      client,
      "freelancer",
      escrow,
      encodeFunctionData({
        abi: artifacts.BidPilotEscrow.abi,
        functionName: "markSubmitted",
        args: [dealHappy, deliveryHash],
      }),
      explorerBase,
      "5. Happy path: Freelancer submits delivery",
      "BidPilotEscrow.markSubmitted"
    )
  );

  txs.push(
    await sendAndWait(
      client,
      "client",
      escrow,
      encodeFunctionData({
        abi: artifacts.BidPilotEscrow.abi,
        functionName: "approve",
        args: [dealHappy],
      }),
      explorerBase,
      "6. Happy path: Client approves",
      "BidPilotEscrow.approve"
    )
  );

  txs.push(
    await sendAndWait(
      client,
      "client",
      escrow,
      encodeFunctionData({
        abi: artifacts.BidPilotEscrow.abi,
        functionName: "settle",
        args: [dealHappy],
      }),
      explorerBase,
      "7. Happy path: Settle ($700 freelancer, $30 commission, $270 refund)",
      "BidPilotEscrow.settle"
    )
  );

  // 3. PolicyViolation proof: deliberate over-budget bindAgreement
  txs.push(
    await sendAndWait(
      client,
      "client",
      escrow,
      encodeFunctionData({
        abi: artifacts.BidPilotEscrow.abi,
        functionName: "fund",
        args: [dealPolicy, budget, 1000, 60n],
      }),
      explorerBase,
      "8. PolicyViolation test: Fund deal",
      "BidPilotEscrow.fund"
    )
  );

  txs.push(
    await sendAndWait(
      client,
      "agent",
      escrow,
      encodeFunctionData({
        abi: artifacts.BidPilotEscrow.abi,
        functionName: "bindAgreement",
        args: [dealPolicy, freelancerW.evmAddress, budget + 1n, agreementHash],
      }),
      explorerBase,
      "9. PolicyViolation proof: Over-budget bindAgreement returns false + emits PolicyViolation",
      "BidPilotEscrow.bindAgreement",
      "Expected status=1 with PolicyViolation event"
    )
  );

  // 4. Dispute path: fund -> bindAgreement -> markSubmitted -> dispute -> resolveDispute
  txs.push(
    await sendAndWait(
      client,
      "client",
      escrow,
      encodeFunctionData({
        abi: artifacts.BidPilotEscrow.abi,
        functionName: "fund",
        args: [dealDispute, budget, 1000, 60n],
      }),
      explorerBase,
      "10. Dispute path: Fund deal",
      "BidPilotEscrow.fund"
    )
  );
  txs.push(
    await sendAndWait(
      client,
      "agent",
      escrow,
      encodeFunctionData({
        abi: artifacts.BidPilotEscrow.abi,
        functionName: "bindAgreement",
        args: [dealDispute, freelancerW.evmAddress, price, agreementHash],
      }),
      explorerBase,
      "11. Dispute path: Bind agreement",
      "BidPilotEscrow.bindAgreement"
    )
  );
  txs.push(
    await sendAndWait(
      client,
      "freelancer",
      escrow,
      encodeFunctionData({
        abi: artifacts.BidPilotEscrow.abi,
        functionName: "markSubmitted",
        args: [dealDispute, deliveryHash],
      }),
      explorerBase,
      "12. Dispute path: Mark submitted",
      "BidPilotEscrow.markSubmitted"
    )
  );
  txs.push(
    await sendAndWait(
      client,
      "client",
      escrow,
      encodeFunctionData({
        abi: artifacts.BidPilotEscrow.abi,
        functionName: "dispute",
        args: [dealDispute],
      }),
      explorerBase,
      "13. Dispute path: Client raises dispute",
      "BidPilotEscrow.dispute"
    )
  );
  txs.push(
    await sendAndWait(
      client,
      "arbiter",
      escrow,
      encodeFunctionData({
        abi: artifacts.BidPilotEscrow.abi,
        functionName: "resolveDispute",
        args: [dealDispute, price / 2n, price / 2n],
      }),
      explorerBase,
      "14. Dispute path: Arbiter resolves 50/50 with 0 commission",
      "BidPilotEscrow.resolveDispute"
    )
  );

  const outPath = path.join(process.cwd(), "docs", "signet", "transactions.json");
  fs.mkdirSync(path.dirname(outPath), { recursive: true });
  fs.writeFileSync(
    outPath,
    JSON.stringify(
      {
        network: "tachi-signet-1",
        executedAt: new Date().toISOString(),
        contracts: { MockUSD: mockUsd, BidPilotEscrow: escrow },
        transactions: txs,
      },
      null,
      2
    )
  );

  console.log(`\nWrote ${txs.length} confirmed Tachi Signet transactions to docs/signet/transactions.json`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
