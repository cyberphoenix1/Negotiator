import { requirePageSession } from "@/modules/auth/guards";
import { Navbar } from "@/components/Navbar";
import { prisma } from "@/lib/db";

export default async function FreelancerDashboardPage() {
  const session = await requirePageSession(["FREELANCER"]);
  const wallet = await prisma.ledgerAccount.findFirst({
    where: { ownerId: session.userId, accountType: "FREELANCER_WALLET" },
  });

  // Explicitly select only freelancer-safe fields (never maxBudgetCents or privateEvalConfig!)
  const openTasks = await prisma.task.findMany({
    where: {
      isHistorical: false,
      transaction: { state: "PUBLISHED" },
    },
    select: {
      id: true,
      title: true,
      description: true,
      category: true,
      complexity: true,
      deadline: true,
      revisionLimit: true,
      acceptanceChecks: {
        select: { id: true, label: true, checkType: true },
        orderBy: { orderIndex: "asc" },
      },
    },
    orderBy: { createdAt: "desc" },
  });

  return (
    <div className="min-h-screen bg-slate-50">
      <Navbar user={{ id: session.userId, name: session.name, email: session.email, role: session.role }} />
      <main className="mx-auto max-w-6xl px-4 py-8 sm:px-6 lg:px-8">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <h1 className="text-2xl font-bold text-slate-900">Freelancer Workspace</h1>
            <p className="text-sm text-slate-600">Signed in as {session.name}.</p>
          </div>
          <div className="rounded-lg border border-slate-200 bg-white px-4 py-2 text-right shadow-sm">
            <div className="text-xs font-medium text-slate-500">
              Simulated Earnings Balance (No Real Funds)
            </div>
            <div className="text-lg font-bold text-emerald-700">
              ${((wallet?.balanceCents ?? 0) / 100).toLocaleString("en-US", { minimumFractionDigits: 2 })}
            </div>
          </div>
        </div>

        <div className="mt-8 rounded-xl border border-slate-200 bg-white p-6 shadow-sm">
          <h2 className="text-base font-semibold text-slate-900">
            Published Procurement Opportunities ({openTasks.length})
          </h2>
          <div className="mt-4 divide-y divide-slate-100">
            {openTasks.map((t) => (
              <div key={t.id} className="py-4">
                <div className="flex items-center justify-between">
                  <div className="font-medium text-slate-900">{t.title}</div>
                  <span className="rounded-full bg-slate-100 px-2.5 py-0.5 text-xs font-medium text-slate-700">
                    {t.category} · {t.complexity}
                  </span>
                </div>
                <p className="mt-1 text-sm text-slate-600">{t.description}</p>
                <div className="mt-2 text-xs text-slate-500">
                  {t.acceptanceChecks.length} deterministic acceptance checks · Revision limit:{" "}
                  {t.revisionLimit}
                </div>
              </div>
            ))}
          </div>
        </div>
      </main>
    </div>
  );
}
