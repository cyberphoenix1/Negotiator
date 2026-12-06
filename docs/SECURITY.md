# BidPilot Security & Trust Model

## 1. Key Custody
- **Server-Held Custodial Demo Keys**: For hackathon/demo usability, the `agent`, `arbiter`, `client`, and `freelancer` Tachi keys are managed server-side via environment variables (`TACHI_*_PRIVATE_KEY`) or a gitignored `.tachi-keys.json` file.
- **Role Separation**: The `agent` key is strictly limited to calling `bindAgreement(...)` on `BidPilotEscrow`. It **cannot** call `approve`, `settle`, `cancel`, or `resolveDispute`.
- **No Browser Key Exposure**: Private keys are never sent to browser clients, API responses, or logs.

## 2. Spending Controls (Defense-in-Depth)
1. **LLM Output Validation**: Gemini responses are parsed against a strict Zod schema (`OFFER | ACCEPT | REJECT | ASK_JUSTIFICATION | WALK_AWAY`, positive integer cents). Invalid outputs are retried and then fall back safely.
2. **Application-Layer Guardrails**: `applyAgentGuardrails` and `TachiEscrowProvider.reserve` reject any offer or agreement above `clientMaxBudgetCents` before any transaction is signed or broadcast.
3. **On-Chain Backstop (`BidPilotEscrow.sol`)**: `bindAgreement` enforces `price <= deal.budget` on-chain. Any violation returns `false` and emits `PolicyViolation(dealId, caller, reason)` without reverting, creating an immutable on-chain audit receipt.

## 3. Trusted Services & Off-Chain Boundaries
- **What the Chain Verifies**:
  - Escrow custody of `MockUSD` (test token)
  - Hard spending cap (`price <= budget`)
  - Role authority (`agent` binds, `client` funds/approves/cancels, `arbiter` resolves disputes, `agent` never releases funds)
  - Canonical `agreementHash` (`bytes32` SHA-256) and `deliveryHash` anchoring
  - Deterministic settlement split (`freelancer`, `agent` 10% savings commission, `client` refund)
- **What the Chain Does NOT Verify**:
  - Work quality or acceptance check execution (performed off-chain by BidPilot's deterministic evaluator)
  - Freelancer identity, reputation scores, or Gemini negotiation reasoning (stored off-chain in PostgreSQL)

## 4. Known Limitations
- **Public On-Chain Budget**: Once a deal is funded on Tachi Signet, `budget` is visible on-chain in `BidPilotEscrow.deals(dealId)`. BidPilot strips `maxBudgetCents`, `privateEvalConfig`, and `privateReasoning` from all freelancer-facing APIs and SSE streams, though a determined user inspecting raw chain events could observe the funded `MockUSD` amount.
- **Test Token Only**: `MockUSD` is a test ERC-20 token (not real BTC or real USD). Tachi EVM contracts do not custody native BTC.
- **Custodial Demo Wallets**: Production deployments should replace server-managed client/freelancer keys with user-controlled Signet/Tachi wallets.
