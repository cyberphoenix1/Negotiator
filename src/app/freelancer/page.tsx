import Link from "next/link";
import { requirePageSession } from "@/modules/auth/guards";
import { Navbar } from "@/components/Navbar";
import { prisma } from "@/lib/db";
import { getEscrowProvider } from "@/modules/escrow";
import { formatCents } from "@/modules/escrow/money";

export default async function FreelancerDashboardPage() {
  const session = await requirePageSession(["FREELANCER"]);
  const escrow = getEscrowProvider();
  const balanceCents = await escrow.getWalletBalanceCents(session.userId, "FREELANCER_WALLET");

  // My proposals & engagements (never select maxBudgetCents or privateEvalConfig)
  const myProposals = await prisma.proposal.findMany({
    where: { freelancerId: session.userId, task: { isHistorical: false } },
    select: {
      id: true,
      proposedPriceCents: true,
      estimatedDays: true,
      status: true,
      createdAt: true,
      task: {
        select: {
          id: true,
          title: true,
          category: true,
          complexity: true,
          deadline: true,
          transaction: {
            select: {
              id: true,
              state: true,
              agreedAmountCents: true,
            },
          },
        },
      },
      negotiation: {
        select: {
          id: true,
          status: true,
          roundCount: true,
          currentOfferCents: true,
        },
      },
    },
    orderBy: { createdAt: "desc" },
  });

  // Published opportunities (never select maxBudgetCents or privateEvalConfig)
  const openTasks = await prisma.task.findMany({
    where: {
      isHistorical: false,
      transaction: { state: { in: ["PUBLISHED", "NEGOTIATING"] } },
    },
    select: {
      id: true,
      title: true,
      description: true,
      category: true,
      complexity: true,
      deadline: true,
      revisionLimit: true,
      client: { select: { name: true } },
      acceptanceChecks: {
        select: { id: true, label: true, checkType: true },
        orderBy: { orderIndex: "asc" },
      },
      proposals: {
        where: { freelancerId: session.userId },
        select: { id: true, status: true },
      },
    },
    orderBy: { createdAt: "desc" },
  });

  return (
    <div className="min-h-screen bg-slate-50">
      <Navbar
        user={{ id: session.userId, name: session.name, email: session.email, role: session.role }}
        isSimulatedEscrow={escrow.isSimulated}
      />
      <main className="mx-auto max-w-6xl px-4 py-8 sm:px-6 lg:px-8">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <h1 className="text-2xl font-bold text-slate-900">Freelancer Workspace</h1>
            <p className="text-sm text-slate-600">
              Browse funded procurement tasks, submit proposals, and negotiate live.
            </p>
          </div>
          <div className="rounded-xl border border-slate-200 bg-white px-4 py-2.5 text-right shadow-xs">
            <div className="text-[11px] font-medium text-slate-500">
              {escrow.isSimulated
                ? "Simulated Earnings Balance (No Real Funds)"
                : "Escrow Earnings Balance"}
            </div>
            <div className="text-lg font-bold text-emerald-700">{formatCents(balanceCents)}</div>
          </div>
        </div>

        {/* My Active Proposals & Engagements */}
        {myProposals.length > 0 && (
          <div className="mt-8 rounded-xl border border-slate-200 bg-white p-6 shadow-xs">
            <h2 className="text-base font-semibold text-slate-900">
              My Proposals & Active Engagements ({myProposals.length})
            </h2>
            <div className="mt-4 divide-y divide-slate-100">
              {myProposals.map((p) => (
                <Link
                  key={p.id}
                  href={`/freelancer/tasks/${p.task.id}`}
                  className="flex flex-wrap items-center justify-between gap-3 py-3 transition hover:bg-slate-50/70"
                >
                  <div>
                    <div className="font-semibold text-slate-900">{p.task.title}</div>
                    <div className="mt-0.5 text-xs text-slate-500">
                      My Quote: {formatCents(p.proposedPriceCents)} · Est. {p.estimatedDays}d ·
                      Proposal: <strong>{p.status}</strong>
                      {p.negotiation &&
                        ` · Negotiation: ${p.negotiation.status} (Round ${p.negotiation.roundCount})`}
                    </div>
                  </div>
                  <div className="flex items-center gap-2">
                    <span className="rounded-full border border-emerald-200 bg-emerald-50 px-2.5 py-0.5 text-xs font-semibold text-emerald-700">
                      {p.task.transaction?.state ?? "PUBLISHED"}
                    </span>
                    <span className="text-xs font-medium text-indigo-600">Open →</span>
                  </div>
                </Link>
              ))}
            </div>
          </div>
        )}

        {/* Job Board */}
        <div className="mt-8 rounded-xl border border-slate-200 bg-white p-6 shadow-xs">
          <h2 className="text-base font-semibold text-slate-900">
            Published Procurement Opportunities ({openTasks.length})
          </h2>
          <div className="mt-4 divide-y divide-slate-100">
            {openTasks.length === 0 ? (
              <p className="py-6 text-sm text-slate-500">
                No published tasks available right now.
              </p>
            ) : (
              openTasks.map((t) => {
                const alreadyProposed = t.proposals.length > 0;
                return (
                  <div key={t.id} className="py-4">
                    <div className="flex flex-wrap items-start justify-between gap-3">
                      <div>
                        <Link
                          href={`/freelancer/tasks/${t.id}`}
                          className="text-base font-semibold text-slate-900 hover:text-indigo-600"
                        >
                          {t.title}
                        </Link>
                        <div className="mt-0.5 text-xs text-slate-500">
                          Client: {t.client.name} · {t.category} · {t.complexity} · Deadline:{" "}
                          {new Date(t.deadline).toLocaleDateString()}
                        </div>
                      </div>
                      <Link
                        href={`/freelancer/tasks/${t.id}`}
                        className={`rounded-lg px-3.5 py-1.5 text-xs font-semibold ${
                          alreadyProposed
                            ? "border border-slate-300 bg-white text-slate-700 hover:bg-slate-50"
                            : "bg-emerald-600 text-white hover:bg-emerald-700"
                        }`}
                      >
                        {alreadyProposed ? "View Proposal / Status →" : "Review & Propose →"}
                      </Link>
                    </div>
                    <p className="mt-2 text-sm text-slate-600 line-clamp-2">{t.description}</p>
                    <div className="mt-2 text-xs text-slate-500">
                      {t.acceptanceChecks.length} deterministic acceptance checks · Revision limit:{" "}
                      {t.revisionLimit}
                    </div>
                  </div>
                );
              })
            )}
          </div>
        </div>
      </main>
    </div>
  );
}
