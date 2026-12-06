import type { EscrowProvider } from "./provider";
import { SimulatedEscrowProvider } from "./simulated-provider";
import { TachiEscrowProvider } from "./tachi-provider";

const simulatedInstance = new SimulatedEscrowProvider();
const tachiInstance = new TachiEscrowProvider();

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
    return tachiInstance;
  }

  throw new Error(
    `Unknown ESCROW_PROVIDER "${mode}". Supported values: simulated | tachi.`
  );
}

export type { EscrowProvider, EscrowOpResult, EscrowOpStatus } from "./provider";
export { EscrowError } from "./simulated-provider";
export { TachiEscrowProvider } from "./tachi-provider";
