import fs from "fs";
import path from "path";
import { randomBytes } from "crypto";
import { TachiClient } from "@tachibtc/tachi-sdk-ts";
import { getTachiWalletIdentity, type TachiRole } from "../src/modules/escrow/tachi-crypto";

const ROLES: TachiRole[] = ["deployer", "agent", "arbiter", "client", "freelancer"];

async function main() {
  const keysPath = path.join(process.cwd(), ".tachi-keys.json");
  const existing: Partial<Record<TachiRole, string>> = fs.existsSync(keysPath)
    ? JSON.parse(fs.readFileSync(keysPath, "utf8"))
    : {};

  let createdAny = false;
  for (const role of ROLES) {
    const envName = `TACHI_${role.toUpperCase()}_PRIVATE_KEY`;
    if (!process.env[envName]?.trim() && !existing[role]) {
      existing[role] = randomBytes(32).toString("hex");
      createdAny = true;
    }
  }

  if (createdAny) {
    fs.writeFileSync(keysPath, JSON.stringify(existing, null, 2));
    console.log("Generated local-only keys in gitignored .tachi-keys.json (keys are never printed).");
  }

  const rpcUrl = process.env.TACHI_RPC_URL?.trim() || "https://rpc-signet.tachibtc.com";
  const client = new TachiClient({ baseUrl: rpcUrl });

  console.log(`\nChecking Tachi Signet VTXO balances on ${rpcUrl}:\n`);
  for (const role of ROLES) {
    const wallet = getTachiWalletIdentity(role);
    let totalSats = 0;
    let unspentCount = 0;
    try {
      const { vtxos } = await client.getAddressVtxos(wallet.pubKeyHex, false);
      const spendable = vtxos.filter((v) => !v.spent && !v.locked);
      unspentCount = spendable.length;
      totalSats = spendable.reduce((sum, v) => sum + v.amount, 0);
    } catch {
      // Address may have 0 VTXOs yet
    }

    console.log(`[${role.toUpperCase()}]`);
    console.log(`  Taproot (Signet P2TR): ${wallet.taprootAddress}`);
    console.log(`  x-only PubKey:         ${wallet.pubKeyHex}`);
    console.log(`  EVM Address:           ${wallet.evmAddress}`);
    console.log(`  Spendable VTXOs:       ${unspentCount} (${totalSats} sats)\n`);
  }

  console.log("Faucet: https://faucet.tachibtc.com/signet");
  console.log("Fund at least: deployer, agent, client, freelancer (and arbiter if running disputes).");
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
