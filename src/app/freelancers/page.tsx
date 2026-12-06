import { requirePageSession } from "@/modules/auth/guards";
import { Navbar } from "@/components/Navbar";
import { FreelancerScoreCard } from "@/components/FreelancerScoreCard";
import { prisma } from "@/lib/db";
import { getEscrowProvider } from "@/modules/escrow";

export default async function TalentDirectoryPage() {
  const session = await requirePageSession();
  const escrow = getEscrowProvider();

  const profiles = await prisma.freelancerProfile.findMany({
    include: {
      user: { select: { id: true, name: true } },
      reputationScores: true,
      _count: { select: { reputationEvidence: true } },
    },
    orderBy: { completedCount: "desc" },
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
        <div>
          <h1 className="text-2xl font-bold text-slate-900">Verified Freelancer Directory</h1>
          <p className="mt-1 text-sm text-slate-600">
            Independent 3-axis reputation (Quality, Reliability, Price Competitiveness) per category with confidence levels.
          </p>
        </div>

        <div className="mt-6 grid gap-5 md:grid-cols-2">
          {profiles.map((p) => (
            <div
              key={p.id}
              className="rounded-xl border border-slate-200 bg-white p-5 shadow-xs space-y-3"
            >
              <div className="flex items-start justify-between gap-2">
                <div>
                  <h2 className="text-base font-bold text-slate-900">{p.user.name}</h2>
                  <p className="text-xs font-medium text-indigo-700">{p.headline}</p>
                </div>
                <span className="rounded-full bg-slate-100 px-2.5 py-0.5 text-xs font-semibold text-slate-700">
                  {p.completedCount} completed · {p._count.reputationEvidence} evidence rows
                </span>
              </div>

              <p className="text-xs text-slate-600">{p.bio}</p>

              <FreelancerScoreCard scores={p.reputationScores} />
            </div>
          ))}
        </div>
      </main>
    </div>
  );
}
