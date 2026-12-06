import type { EscrowProvider } from "./provider";
import { SimulatedEscrowProvider } from "./simulated-provider";

const simulatedInstance = new SimulatedEscrowProvider();

/**
 * Resolves the active EscrowProvider from ESCROW_PROVIDER env var (simulated | tachi).
 * Defaults to "simulated".
 */
export function getEscrowProvider(): EscrowProvider {
  const mode = (process.env.ESCROW_PROVIDER ?? "simulated").trim().toLowerCase();

  if (mode === "simulated") {
    return simulatedInstance;
  }

  if (mode === "tachi") {
    throw new Error("Tachi on-chain escrow provider is not implemented yet.");
  }

  throw new Error(
    `Unknown ESCROW_PROVIDER "${mode}". Supported values: simulated | tachi.`
  );
}

export type { EscrowProvider, EscrowOpResult, EscrowOpStatus } from "./provider";
export { EscrowError } from "./simulated-provider";
