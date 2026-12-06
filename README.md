# BidPilot — Autonomous AI Procurement Agent

BidPilot is an autonomous AI procurement agent built with Next.js (App Router), TypeScript, PostgreSQL/Prisma, Google Gemini (`@google/genai`), and optional on-chain escrow on **Tachi (Bitcoin Signet EVM)**.

## What the Agent Does Autonomously
- **Evaluates Talent & Benchmarks**: Reads each freelancer's independent 3-axis reputation (`QualityScore`, `ReliabilityScore`, `PriceCompetitivenessScore`), confidence level (`UNVERIFIED` through `HIGH`), evidence history, and comparable historical settled prices.
- **Negotiates Live with Hard Guardrails**: Uses Gemini (`GEMINI_MODEL`, strict Zod-validated JSON actions) to make opening offers (typically 55–70% of budget), ask for justification, counter, accept within budget, or walk away. Hardcoded server guardrails ensure it never offers or accepts above `clientMaxBudgetCents`, never leaks budget/private notes to freelancers, and enforces a 6-round limit.
- **Locks Agreements & Coordinates Lifecycle**: Upon agreement, computes a canonical sorted-key JSON + SHA-256 hash, locks the contract, and reserves escrow.

## Where Tachi (Bitcoin Signet EVM) Is Used
When `ESCROW_PROVIDER=tachi` is enabled:
- **On-Chain Escrow (`BidPilotEscrow.sol`)**: Holds `MockUSD` test tokens across `FUNDED -> AGREED -> SUBMITTED -> APPROVED -> SETTLED` (plus `DISPUTED` / `CANCELLED`).
- **Agreement Hash Anchoring**: `bindAgreement(dealId, freelancer, price, agreementHash)` anchors the app's SHA-256 agreement hash (`bytes32`) on-chain.
- **On-Chain Spending Cap & `PolicyViolation` Proofs**: The `agent` key can bind agreements up to `deal.budget` but can **never** release or withdraw funds. Over-budget or unauthorized calls return `false` and emit `PolicyViolation(dealId, caller, reason)` with a confirmed receipt.
- **Deterministic Settlement Split**: `settle(dealId)` distributes `price` to the freelancer, `floor((budget - price) * 10%)` commission to the agent, and the remaining savings back to the client.

## What Is Mocked or Runs Off-Chain
- **Test Token (`MockUSD`)**: Tachi contracts do not custody native BTC; escrow value uses `MockUSD` (`mUSD`, labeled *test token, not real BTC*).
- **Simulated Mode (`ESCROW_PROVIDER=simulated`, default)**: Uses an internal double-entry PostgreSQL ledger (`SimulatedEscrowProvider`, clearly labeled *Simulated Escrow, No Real Funds*).
- **Off-Chain Components**: Gemini LLM negotiation, deterministic acceptance-check evaluation, file/text delivery storage, reputation scoring, and custodial demo wallet key management (`TACHI_*_PRIVATE_KEY` / `.tachi-keys.json`).

## Setup & Run (Clean Clone)
1. **Install app & contract dependencies**:
   ```powershell
   npm install
   cd contracts; npm install; npm run export; cd ..
   ```
2. **Configure `.env`**:
   Copy `.env.example` to `.env` and set `DATABASE_URL`, `SESSION_SECRET`, `GEMINI_API_KEY`, `GEMINI_MODEL`, and `ESCROW_PROVIDER` (`simulated` or `tachi`).
3. **Start PostgreSQL, push schema, and seed**:
   ```powershell
   npx prisma dev -n bidpilot -P 5432 --shadow-db-port 5433
   npx prisma db push
   npm run db:seed
   ```
4. **Run the app**:
   ```powershell
   npm run dev
   ```
5. **Tachi Signet Setup (optional for on-chain mode)**:
   ```powershell
   npx tsx scripts/tachi-wallets.ts   # prints tb1p... Signet P2TR addresses to fund at faucet.tachibtc.com/signet
   npx tsx scripts/tachi-deploy.ts    # deploys MockUSD & BidPilotEscrow -> docs/signet/deployment.json
   npx tsx scripts/tachi-check.ts     # verifies bytecode via RPC
   npx tsx scripts/tachi-demo-e2e.ts  # runs full lifecycle + PolicyViolation -> docs/signet/transactions.json
   ```

## Seeded Demo Credentials (Password: `password123`)
- **Client**: `client@bidpilot.demo`, `client2@bidpilot.demo`
- **Admin**: `admin@bidpilot.demo`
- **Freelancers**: `maya@bidpilot.demo` (premium), `nina@bidpilot.demo` (balanced), `devon@bidpilot.demo` (cheap/unreliable), `aria@bidpilot.demo` (new/unverified), `liam@bidpilot.demo`, `sofia@bidpilot.demo`, `kenji@bidpilot.demo`

## Tachi Signet Contracts & Transactions
See [docs/signet/deployment.json](docs/signet/deployment.json) and [docs/signet/transactions.json](docs/signet/transactions.json) once deployed and funded on Tachi Signet (`https://signet.tachibtcscan.com`).
