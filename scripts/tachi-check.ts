import fs from "fs";
import path from "path";
import { TachiClient } from "@tachibtc/tachi-sdk-ts";

async function main() {
  const deploymentPath = path.join(process.cwd(), "docs", "signet", "deployment.json");
  if (!fs.existsSync(deploymentPath)) {
    throw new Error("docs/signet/deployment.json not found. Run scripts/tachi-deploy.ts first.");
  }

  const deployment = JSON.parse(fs.readFileSync(deploymentPath, "utf8"));
  const rpcUrl = deployment.rpcUrl || "https://rpc-signet.tachibtc.com";
  const explorerUrl = (deployment.explorerUrl || "https://signet.tachibtcscan.com").replace(/\/$/, "");
  const client = new TachiClient({ baseUrl: rpcUrl });

  for (const name of ["MockUSD", "BidPilotEscrow"] as const) {
    const info = deployment.contracts[name];
    const codeRes = await client.getEvmCode(info.address);
    const hasCode = Boolean(codeRes.code && codeRes.code !== "0x" && codeRes.code.length > 2);
    console.log(`${name} (${info.address}): bytecode=${hasCode ? "PRESENT" : "EMPTY"}`);
    console.log(`  Explorer Address: ${explorerUrl}/address/${info.address}`);
    console.log(`  Explorer Tx:      ${explorerUrl}/tx/${info.deployTxHash}`);

    // Also verify receipt via RPC as fallback/confirmation
    const receipt = await client.getEvmReceipt(info.deployTxHash);
    console.log(`  RPC Receipt:      status=${receipt.status} gas_used=${receipt.gas_used}\n`);

    if (!hasCode || receipt.status !== 1) {
      throw new Error(`Verification failed for ${name}`);
    }
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
