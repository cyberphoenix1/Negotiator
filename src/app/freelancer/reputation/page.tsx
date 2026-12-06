import Link from "next/link";
import { requirePageSession } from "@/modules/auth/guards";
import { Navbar } from "@/components/Navbar";
import { FreelancerScoreCard } from "@/components/FreelancerScoreCard";
import { prisma } from "@/lib/db";
import { getEscrowProvider } from "@/modules/escrow";

export default async function FreelancerReputationPage() {
  const session = await requirePageSession(["FREELANCER"]);
  const escrow = getEscrowProvider();

  const profile = await prisma.freelancerProfile.findUnique({
    where: { userId: session.userId },
    include: {
      reputationScores: true,
      reputationEvidence: {
        include: {
          transaction: {
            select: {
              id: true,
              task: { select: { title: true } },
            },
          },
        },
        orderBy: { createdAt: "desc" },
      },
    },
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

      <main className="mx-auto max-w-5xl px-4 py-8 sm:px-6 lg:px-8">
        <Link href="/freelancer" className="text-xs font-medium text-indigo-600 hover:underline">
          ← Back to Freelancer Workspace
        </Link>
        <h1 className="mt-1 text-2xl font-bold text-slate-900">My Reputation & Evidence Ledger</h1>
        <p className="text-sm text-slate-600">
          Three independent scores per category — never merged into a single number. Only completed, verified transactions update scores.
        </p>

        <div className="mt-6 rounded-xl border border-slate-200 bg-white p-6 shadow-xs">
          <h2 className="text-sm font-semibold text-slate-900">
            Category Scores ({profile?.completedCount ?? 0} completed transactions)
          </h2>
          <div className="mt-4">
            <FreelancerScoreCard scores={profile?.reputationScores ?? []} />
          </div>
        </div>

        <div className="mt-6 rounded-xl border border-slate-200 bg-white p-6 shadow-xs">
          <h2 className="text-sm font-semibold text-slate-900">
            Reputation Evidence History ({profile?.reputationEvidence.length ?? 0})
          </h2>
          <div className="mt-4 space-y-3">
            {!profile || profile.reputationEvidence.length === 0 ? (
              <p className="text-xs text-slate-500">
                No reputation evidence records yet. Complete a verified transaction to build your score history.
              </p>
            ) : (
              profile.reputationEvidence.map((ev) => (
                <div
                  key={ev.id}
                  className="rounded-lg border border-slate-200 bg-slate-50 p-3 text-xs"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="font-bold text-slate-900">
                      {ev.category} · {ev.scoreAxis}
                    </span>
                    <span
                      className={`font-mono font-bold ${
                        ev.delta >= 0 ? "text-emerald-700" : "text-red-700"
                      }`}
                    >
                      {ev.previousScore} → {ev.newScore} ({ev.delta >= 0 ? `+${ev.delta}` : ev.delta})
                    </span>
                  </div>
                  <p className="mt-1 text-slate-700">{ev.reason}</p>
                  <div className="mt-1 text-[11px] text-slate-500">
                    Task: {ev.transaction?.task.title ?? "Historical Transaction"} ·{" "}
                    {new Date(ev.createdAt).toLocaleDateString()}
                  </div>
                </div>
              ))
            )}
          </div>
        </div>
      </main>
    </div>
  );
}
