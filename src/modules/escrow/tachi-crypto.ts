import fs from "fs";
import path from "path";
import { schnorr } from "@noble/curves/secp256k1.js";
import { evmAddressFromPubKey, type EVMSigner } from "@tachibtc/tachi-sdk-ts";

export type TachiRole = "deployer" | "agent" | "arbiter" | "client" | "freelancer";

export interface TachiWalletIdentity {
  role: TachiRole;
  pubKeyHex: string; // 32-byte x-only pubkey hex (no 0x)
  evmAddress: string; // 0x-prefixed 20-byte address
  taprootAddress: string; // tb1p... signet bech32m P2TR address
  signer: EVMSigner;
}

const BECH32M_CONST = 0x2bc830a3;
const CHARSET = "qpzry9x8gf2tvdw0s3jn54khce6mua7l";

function polymod(values: number[]): number {
  const GEN = [0x3b6a57b2, 0x26508e6d, 0x1ea119fa, 0x3d4233dd, 0x2a1462b3];
  let chk = 1;
  for (const v of values) {
    const b = chk >> 25;
    chk = ((chk & 0x1ffffff) << 5) ^ v;
    for (let i = 0; i < 5; i++) {
      if ((b >> i) & 1) chk ^= GEN[i];
    }
  }
  return chk;
}

function hrpExpand(hrp: string): number[] {
  const ret: number[] = [];
  for (let i = 0; i < hrp.length; i++) ret.push(hrp.charCodeAt(i) >> 5);
  ret.push(0);
  for (let i = 0; i < hrp.length; i++) ret.push(hrp.charCodeAt(i) & 31);
  return ret;
}

function convertBits(data: Uint8Array, fromBits: number, toBits: number, pad: boolean): number[] {
  let acc = 0;
  let bits = 0;
  const ret: number[] = [];
  const maxv = (1 << toBits) - 1;
  for (const value of data) {
    acc = (acc << fromBits) | value;
    bits += fromBits;
    while (bits >= toBits) {
      bits -= toBits;
      ret.push((acc >> bits) & maxv);
    }
  }
  if (pad && bits > 0) {
    ret.push((acc << (toBits - bits)) & maxv);
  }
  return ret;
}

/**
 * Encodes a 32-byte x-only public key as a Signet bech32m Taproot (P2TR) address (`tb1p...`).
 */
export function encodeSignetTaprootAddress(xOnlyPubKeyHex: string): string {
  const clean = xOnlyPubKeyHex.replace(/^0x/i, "");
  const bytes = Buffer.from(clean, "hex");
  if (bytes.length !== 32) {
    throw new Error(`Expected 32-byte x-only pubkey, got ${bytes.length} bytes`);
  }
  const hrp = "tb";
  const data = [1, ...convertBits(bytes, 8, 5, true)];
  const values = [...hrpExpand(hrp), ...data, 0, 0, 0, 0, 0, 0];
  const mod = polymod(values) ^ BECH32M_CONST;
  const checksum: number[] = [];
  for (let p = 0; p < 6; p++) {
    checksum.push((mod >> (5 * (5 - p))) & 31);
  }
  return `${hrp}1${[...data, ...checksum].map((d) => CHARSET[d]).join("")}`;
}

function getKeysFilePath(): string {
  return path.join(process.cwd(), ".tachi-keys.json");
}

function loadKeysFile(): Partial<Record<TachiRole, string>> {
  const filePath = getKeysFilePath();
  if (!fs.existsSync(filePath)) return {};
  try {
    return JSON.parse(fs.readFileSync(filePath, "utf8")) as Partial<Record<TachiRole, string>>;
  } catch {
    return {};
  }
}

function getEnvKeyName(role: TachiRole): string {
  return `TACHI_${role.toUpperCase()}_PRIVATE_KEY`;
}

/**
 * Loads a role's private key from env or gitignored `.tachi-keys.json`.
 * Never logs or returns the raw private key.
 */
export function getTachiWalletIdentity(role: TachiRole): TachiWalletIdentity {
  const envVal = process.env[getEnvKeyName(role)]?.trim();
  const fileKeys = loadKeysFile();
  const rawHex = (envVal || fileKeys[role] || "").replace(/^0x/i, "");

  if (!rawHex || rawHex.length !== 64) {
    throw new Error(
      `Missing ${getEnvKeyName(role)} (and no entry in .tachi-keys.json). Run: npx tsx scripts/tachi-wallets.ts`
    );
  }

  const privBytes = Buffer.from(rawHex, "hex");
  const pubBytes = schnorr.getPublicKey(privBytes);
  const pubKeyHex = Buffer.from(pubBytes).toString("hex");
  const evmAddress = evmAddressFromPubKey(pubKeyHex);
  const taprootAddress = encodeSignetTaprootAddress(pubKeyHex);

  const signer: EVMSigner = (sigHash: Uint8Array) => schnorr.sign(sigHash, privBytes);

  return {
    role,
    pubKeyHex,
    evmAddress,
    taprootAddress,
    signer,
  };
}
