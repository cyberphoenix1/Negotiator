# BidPilot Live Demo Click Path (Two Browser Windows)

## Preparation
1. Start PostgreSQL (`npx prisma dev -n bidpilot -P 5432 --shadow-db-port 5433`), run `npm run db:seed`, and start the app (`npm run dev`).
2. Open **Window A (Client)** at `http://localhost:3000/login` and click **Elena Vance (Apex Procurement)** (`client@bidpilot.demo`).
3. Open **Window B (Freelancer, Incognito)** at `http://localhost:3000/login` and click **Nina Kowalski** (`nina@bidpilot.demo`).

## Live Walkthrough
1. **Client Creates & Funds Task (Window A)**:
   - Click **+ New Procurement Task** (`/client/tasks/new`), enter scope & private max budget (e.g. `$1,000`), configure deterministic acceptance checks, acknowledge the 10% savings commission, and click **Create, Fund Simulated Escrow & Publish**.
   - Note the active escrow badge in the navbar (`Simulated Escrow` or `Tachi / Bitcoin Signet · MockUSD Test Token`).
2. **Freelancer Reviews Requirements & Proposes (Window B)**:
   - Refresh `/freelancer`, open the newly published task (`/freelancer/tasks/[id]`).
   - Point out that **max budget and private eval config are NOT visible** — only deliverables, deadline, and deterministic acceptance checks.
   - Submit a proposal (e.g. `$920`, 3 days, technical pitch).
3. **Live Autonomous Gemini Negotiation (Both Windows)**:
   - BidPilot's Gemini agent immediately evaluates Nina's 3-axis reputation + benchmarks and posts an opening offer (typically 55–70% of max budget).
   - Both **Window A** and **Window B** stream the negotiation live via SSE (`/api/negotiations/[id]/stream`).
   - Show **Window A**'s private `Agent Activity Log` (`privateReasoning`), then switch to **Window B** and show that `privateReasoning` is completely absent.
   - In **Window B**, submit a **Counteroffer** (e.g. `$780`) — watch Gemini respond automatically in **Window A & B**.
   - Click **Accept Agent Offer** (or let Gemini accept) — watch the **Locked Agreement v1** card appear with the canonical **SHA-256 hash** (and on-chain `txRef` link to `signet.tachibtcscan.com` when `ESCROW_PROVIDER=tachi`).
