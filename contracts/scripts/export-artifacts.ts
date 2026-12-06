import fs from "fs";
import path from "path";

const artifactsDir = path.join(__dirname, "..", "artifacts", "contracts");
const outDir = path.join(__dirname, "..", "artifacts-export");
fs.mkdirSync(outDir, { recursive: true });

const mockUsd = JSON.parse(
  fs.readFileSync(path.join(artifactsDir, "MockUSD.sol", "MockUSD.json"), "utf8")
);
const escrow = JSON.parse(
  fs.readFileSync(path.join(artifactsDir, "BidPilotEscrow.sol", "BidPilotEscrow.json"), "utf8")
);

const exported = {
  exportedAt: new Date().toISOString(),
  MockUSD: {
    contractName: mockUsd.contractName,
    abi: mockUsd.abi,
    bytecode: mockUsd.bytecode,
  },
  BidPilotEscrow: {
    contractName: escrow.contractName,
    abi: escrow.abi,
    bytecode: escrow.bytecode,
  },
};

fs.writeFileSync(
  path.join(outDir, "contracts.json"),
  JSON.stringify(exported, null, 2)
);

console.log("Exported ABI and bytecode to contracts/artifacts-export/contracts.json");
