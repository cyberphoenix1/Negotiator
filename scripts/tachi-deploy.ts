import fs from "fs";
import path from "path";
import { encodeDeployData, type Abi } from "viem";
import {
  TachiClient,
  buildDeployTx,
  signEVMTx,
  evmTxHash,
  maxGasFeeSats,
  MAX_GAS_PER_EVM_CALL,
  MIN_GAS_PRICE,
  type EVMReceipt,
} from "@tachibtc/tachi-sdk-ts";
import { getTachiWalletIdentity } from "../src/modules/escrow/tachi-crypto";

interface ExportedArtifacts {
  MockUSD: { abi: Abi; bytecode: `0x${string}` };
  BidPilotEscrow: { abi: Abi; bytecode: `0x${string}` };
}

async function waitForReceipt(client: TachiClient, txHash: string, timeoutMs = 60_000): Promise<EVMReceipt> {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    try {
      const receipt = await client.getEvmReceipt(txHash);
      if (receipt) return receipt;
    } catch {
      // Not committed yet
    }
    await new Promise((r) => setTimeout(r, 2000));
  }
  throw new Error(`Timed out waiting for EVM receipt for tx ${txHash}`);
}

async function deployContract(
  client: TachiClient,
  deployerRole: "deployer",
  initCode: `0x${string}`,
  label: string
) {
  const deployer = getTachiWalletIdentity(deployerRole);
  const sim = await client.evmCall({ from: deployer.evmAddress, data: initCode });
  const estimated = BigInt(Math.ceil((sim.gas_used || 300_000) * 1.25));
  const gasLimit = estimated > MAX_GAS_PER_EVM_CALL ? MAX_GAS_PER_EVM_CALL : estimated;

  const { vtxos } = await client.getAddressVtxos(deployer.pubKeyHex, false);
  const spendable = vtxos.filter((v) => !v.spent && !v.locked).sort((a, b) => b.amount - a.amount);
  if (spendable.length === 0) {
    throw new Error(
      `Deployer ${deployer.taprootAddress} has 0 spendable VTXOs. Fund it at https://faucet.tachibtc.com/signet`
    );
  }

  const nonce = await client.getEvmNonce(deployer.pubKeyHex);
  const gasPrice = MIN_GAS_PRICE;
  const maxFee = maxGasFeeSats({ gasLimit, gasPrice });

  const selected = spendable[0];
  if (BigInt(selected.amount) < maxFee) {
    throw new Error(
      `Insufficient VTXO amount (${selected.amount} sats) for maxGasFeeSats (${maxFee} sats).`
    );
  }

  const change = BigInt(selected.amount) - maxFee;
  const unsigned = buildDeployTx({
    inputs: [selected.id],
    outputs: change > 0n ? [{ owner: deployer.pubKeyHex, amount: change }] : [],
    pubKey: deployer.pubKeyHex,
    nonce,
    gasLimit,
    gasPrice,
    initCode,
  });

  const signed = await signEVMTx(unsigned, deployer.signer);
  const txHash = await evmTxHash(signed);
  console.log(`Broadcasting ${label} deploy tx: ${txHash}`);
  await client.sendEvmTx(signed);

  const receipt = await waitForReceipt(client, txHash);
  if (receipt.status !== 1 || !receipt.contract_address) {
    throw new Error(`${label} deploy failed (status=${receipt.status}): ${receipt.error ?? "unknown"}`);
  }
  console.log(`${label} deployed at ${receipt.contract_address} (gas_used=${receipt.gas_used})`);
  return { address: receipt.contract_address, txHash, gasUsed: receipt.gas_used };
}

async function main() {
  const rpcUrl = process.env.TACHI_RPC_URL?.trim() || "https://rpc-signet.tachibtc.com";
  const explorerUrl = (process.env.TACHI_EXPLORER_URL?.trim() || "https://signet.tachibtcscan.com").replace(/\/$/, "");
  const client = new TachiClient({ baseUrl: rpcUrl });

  const artifactsPath = path.join(process.cwd(), "contracts", "artifacts-export", "contracts.json");
  if (!fs.existsSync(artifactsPath)) {
    throw new Error("Missing contracts/artifacts-export/contracts.json. Run: cd contracts && npm run export");
  }
  const artifacts = JSON.parse(fs.readFileSync(artifactsPath, "utf8")) as ExportedArtifacts;

  const deployer = getTachiWalletIdentity("deployer");
  const agent = getTachiWalletIdentity("agent");
  const arbiter = getTachiWalletIdentity("arbiter");

  console.log("Deploying MockUSD and BidPilotEscrow to Tachi Signet...");
  console.log(`Deployer EVM: ${deployer.evmAddress}`);
  console.log(`Agent EVM:    ${agent.evmAddress}`);
  console.log(`Arbiter EVM:  ${arbiter.evmAddress}`);

  const mockUsdInit = encodeDeployData({
    abi: artifacts.MockUSD.abi,
    bytecode: artifacts.MockUSD.bytecode,
    args: [],
  });
  const mockUsdRes = await deployContract(client, "deployer", mockUsdInit, "MockUSD");

  const escrowInit = encodeDeployData({
    abi: artifacts.BidPilotEscrow.abi,
    bytecode: artifacts.BidPilotEscrow.bytecode,
    args: [mockUsdRes.address, agent.evmAddress, arbiter.evmAddress],
  });
  const escrowRes = await deployContract(client, "deployer", escrowInit, "BidPilotEscrow");

  const deployment = {
    network: "tachi-signet-1",
    chainId: 1413695561,
    chainIdHex: "0x54434849",
    rpcUrl,
    explorerUrl,
    deployedAt: new Date().toISOString(),
    deployer: {
      evmAddress: deployer.evmAddress,
      taprootAddress: deployer.taprootAddress,
    },
    roles: {
      agentEvmAddress: agent.evmAddress,
      arbiterEvmAddress: arbiter.evmAddress,
    },
    contracts: {
      MockUSD: {
        address: mockUsdRes.address,
        deployTxHash: mockUsdRes.txHash,
        gasUsed: mockUsdRes.gasUsed,
        explorerAddressUrl: `${explorerUrl}/address/${mockUsdRes.address}`,
        explorerTxUrl: `${explorerUrl}/tx/${mockUsdRes.txHash}`,
      },
      BidPilotEscrow: {
        address: escrowRes.address,
        deployTxHash: escrowRes.txHash,
        gasUsed: escrowRes.gasUsed,
        explorerAddressUrl: `${explorerUrl}/address/${escrowRes.address}`,
        explorerTxUrl: `${explorerUrl}/tx/${escrowRes.txHash}`,
      },
    },
  };

  const outDir = path.join(process.cwd(), "docs", "signet");
  fs.mkdirSync(outDir, { recursive: true });
  fs.writeFileSync(path.join(outDir, "deployment.json"), JSON.stringify(deployment, null, 2));
  console.log("\nSaved deployment metadata to docs/signet/deployment.json");
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
