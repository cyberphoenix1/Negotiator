import { requirePageSession } from "@/modules/auth/guards";
import { Navbar } from "@/components/Navbar";
import { prisma } from "@/lib/db";
import { getEscrowProvider } from "@/modules/escrow";

export default async function AdminDashboardPage() {
  const session = await requirePageSession(["ADMIN"]);
  const escrow = getEscrowProvider();
  const freelancers = await prisma.freelancerProfile.findMany({
    include: {
      user: { select: { id: true, name: true, email: true } },
      reputationScores: true,
    },
    orderBy: { completedCount: "desc" },
  });

  return (
    <div className="min-h-screen bg-slate-50">
      <Navbar
        user={{ id: session.userId, name: session.name, email: session.email, role: session.role }}
        isSimulatedEscrow={escrow.isSimulated}
      />
      <main className="mx-auto max-w-6xl px-4 py-8 sm:px-6 lg:px-8">
        <h1 className="text-2xl font-bold text-slate-900">Admin Arbitration & Talent Database</h1>
        <p className="mt-1 text-sm text-slate-600">
          Review disputes and inspect verified 3-axis freelancer reputation records.
        </p>

        <div className="mt-8 rounded-xl border border-slate-200 bg-white p-6 shadow-sm">
          <h2 className="text-base font-semibold text-slate-900">
            Freelancer Directory ({freelancers.length})
          </h2>
          <div className="mt-4 divide-y divide-slate-100">
            {freelancers.map((f) => (
              <div key={f.id} className="flex flex-wrap items-center justify-between gap-4 py-3">
                <div>
                  <div className="font-medium text-slate-900">{f.user.name}</div>
                  <div className="text-xs text-slate-500">{f.headline}</div>
                </div>
                <div className="flex flex-wrap gap-2">
                  {f.reputationScores.map((s) => (
                    <span
                      key={s.id}
                      className="rounded-md border border-slate-200 bg-slate-50 px-2.5 py-1 text-xs text-slate-700"
                    >
                      {s.category}:{" "}
                      {s.confidence === "UNVERIFIED"
                        ? "UNVERIFIED"
                        : `Q:${s.qualityScore} R:${s.reliabilityScore} P:${s.priceCompetitivenessScore} (${s.confidence})`}
                    </span>
                  ))}
                </div>
              </div>
            ))}
          </div>
        </div>
      </main>
    </div>
  );
}
