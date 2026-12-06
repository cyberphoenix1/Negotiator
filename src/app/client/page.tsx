import Link from "next/link";
import { requirePageSession } from "@/modules/auth/guards";
import { Navbar } from "@/components/Navbar";
import { WalletTopupButton } from "@/components/WalletTopupButton";
import { prisma } from "@/lib/db";
import { getEscrowProvider } from "@/modules/escrow";
import { formatCents } from "@/modules/escrow/money";

export default async function ClientDashboardPage() {
  const session = await requirePageSession(["CLIENT"]);
  const escrow = getEscrowProvider();
  const balanceCents = await escrow.getWalletBalanceCents(session.userId, "CLIENT_WALLET");
  const recentLedger = await escrow.getRecentUserLedgerEntries(
    session.userId,
    "CLIENT_WALLET",
    6
  );

  const tasks = await prisma.task.findMany({
    where: { clientId: session.userId, isHistorical: false },
    include: {
      transaction: true,
      _count: { select: { proposals: true, acceptanceChecks: true } },
    },
    orderBy: { createdAt: "desc" },
  });

  return (
    <div className="min-h-screen bg-slate-50">
      <Navbar
        user={{
          id: session.userId,
          name: session.name,
          email: session.email,
          role: session.role,
        }}
        isSimulatedEscrow={escrow.isSimulated}
      />
      <main className="mx-auto max-w-6xl px-4 py-8 sm:px-6 lg:px-8">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <h1 className="text-2xl font-bold text-slate-900">Client Procurement Console</h1>
            <p className="text-sm text-slate-600">
              Delegate hiring, fund escrow, and track autonomous AI negotiations.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-4">
            <div className="rounded-xl border border-slate-200 bg-white px-4 py-2.5 text-right shadow-xs">
              <div className="text-[11px] font-medium text-slate-500">
                {escrow.isSimulated ? "Simulated Wallet (No Real Funds)" : "Escrow Wallet Balance"}
              </div>
              <div className="text-lg font-bold text-slate-900">
                {formatCents(balanceCents)}
              </div>
              {escrow.isSimulated && <WalletTopupButton />}
            </div>
            <Link
              href="/client/tasks/new"
              className="rounded-lg bg-indigo-600 px-4 py-2.5 text-sm font-semibold text-white shadow-xs hover:bg-indigo-700"
            >
              + New Procurement Task
            </Link>
          </div>
        </div>

        <div className="mt-8 grid gap-6 lg:grid-cols-12">
          <div className="rounded-xl border border-slate-200 bg-white p-6 shadow-xs lg:col-span-8">
            <h2 className="text-base font-semibold text-slate-900">
              Your Procurement Tasks ({tasks.length})
            </h2>
            <div className="mt-4 divide-y divide-slate-100">
              {tasks.length === 0 ? (
                <p className="py-6 text-sm text-slate-500">
                  No tasks yet. Create one to start delegating procurement to BidPilot.
                </p>
              ) : (
                tasks.map((t) => (
                  <Link
                    key={t.id}
                    href={`/client/tasks/${t.id}`}
                    className="flex flex-wrap items-center justify-between gap-3 py-3.5 transition hover:bg-slate-50/70"
                  >
                    <div>
                      <div className="font-semibold text-slate-900">{t.title}</div>
                      <div className="mt-0.5 text-xs text-slate-500">
                        {t.category} · {t.complexity} · Max Budget:{" "}
                        {formatCents(t.maxBudgetCents)} · {t._count.acceptanceChecks} checks ·{" "}
                        {t._count.proposals} proposals
                      </div>
                    </div>
                    <div className="flex items-center gap-2">
                      <span className="rounded-full border border-indigo-200 bg-indigo-50 px-2.5 py-0.5 text-xs font-semibold text-indigo-700">
                        {t.transaction?.state ?? "CREATED"}
                      </span>
                      <span className="text-xs font-medium text-indigo-600">Open →</span>
                    </div>
                  </Link>
                ))
              )}
            </div>
          </div>

          <div className="rounded-xl border border-slate-200 bg-white p-6 shadow-xs lg:col-span-4">
            <h2 className="text-base font-semibold text-slate-900">
              Recent Escrow Ledger Activity
            </h2>
            <p className="text-[11px] text-slate-500">
              {escrow.isSimulated ? "Simulated double-entry ledger (no real funds)" : escrow.providerName}
            </p>
            <div className="mt-4 space-y-2.5">
              {recentLedger.length === 0 ? (
                <p className="text-xs text-slate-500">No ledger entries yet.</p>
              ) : (
                recentLedger.map((entry) => (
                  <div
                    key={entry.id}
                    className="rounded-lg border border-slate-100 bg-slate-50 p-2.5 text-xs"
                  >
                    <div className="flex items-center justify-between font-semibold text-slate-800">
                      <span>{entry.entryType}</span>
                      <span>{formatCents(entry.amountCents)}</span>
                    </div>
                    <div className="mt-0.5 text-slate-600">{entry.description}</div>
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      </main>
    </div>
  );
}
