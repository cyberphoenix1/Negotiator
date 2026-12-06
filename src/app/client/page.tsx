import { requirePageSession } from "@/modules/auth/guards";
import { Navbar } from "@/components/Navbar";
import { prisma } from "@/lib/db";

export default async function ClientDashboardPage() {
  const session = await requirePageSession(["CLIENT"]);
  const wallet = await prisma.ledgerAccount.findFirst({
    where: { ownerId: session.userId, accountType: "CLIENT_WALLET" },
  });
  const tasks = await prisma.task.findMany({
    where: { clientId: session.userId, isHistorical: false },
    include: { transaction: true },
    orderBy: { createdAt: "desc" },
  });

  return (
    <div className="min-h-screen bg-slate-50">
      <Navbar user={{ id: session.userId, name: session.name, email: session.email, role: session.role }} />
      <main className="mx-auto max-w-6xl px-4 py-8 sm:px-6 lg:px-8">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <h1 className="text-2xl font-bold text-slate-900">Client Procurement Console</h1>
            <p className="text-sm text-slate-600">Welcome back, {session.name}.</p>
          </div>
          <div className="rounded-lg border border-slate-200 bg-white px-4 py-2 text-right shadow-sm">
            <div className="text-xs font-medium text-slate-500">
              Simulated Wallet Balance (No Real Funds)
            </div>
            <div className="text-lg font-bold text-slate-900">
              ${((wallet?.balanceCents ?? 0) / 100).toLocaleString("en-US", { minimumFractionDigits: 2 })}
            </div>
          </div>
        </div>

        <div className="mt-8 rounded-xl border border-slate-200 bg-white p-6 shadow-sm">
          <h2 className="text-base font-semibold text-slate-900">Your Active Tasks ({tasks.length})</h2>
          <div className="mt-4 divide-y divide-slate-100">
            {tasks.length === 0 ? (
              <p className="py-4 text-sm text-slate-500">No active tasks yet.</p>
            ) : (
              tasks.map((t) => (
                <div key={t.id} className="flex items-center justify-between py-3">
                  <div>
                    <div className="font-medium text-slate-900">{t.title}</div>
                    <div className="text-xs text-slate-500">
                      {t.category} · Max Budget: ${(t.maxBudgetCents / 100).toFixed(2)} · State:{" "}
                      <span className="font-semibold text-indigo-700">
                        {t.transaction?.state ?? "CREATED"}
                      </span>
                    </div>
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
