import Link from "next/link";
import { notFound } from "next/navigation";
import { requirePageSession } from "@/modules/auth/guards";
import { serializeTaskForFreelancer } from "@/modules/auth/serializers";
import { Navbar } from "@/components/Navbar";
import { ProposalForm } from "@/components/ProposalForm";
import { AgreementCard } from "@/components/AgreementCard";
import { LiveNegotiationPanel } from "@/components/LiveNegotiationPanel";
import { serializeNegotiationMessageForFreelancer } from "@/modules/auth/serializers";
import { prisma } from "@/lib/db";
import { getEscrowProvider } from "@/modules/escrow";
import { formatCents } from "@/modules/escrow/money";

export default async function FreelancerTaskDetailPage(context: {
  params: Promise<{ id: string }>;
}) {
  const session = await requirePageSession(["FREELANCER"]);
  const escrow = getEscrowProvider();
  const { id } = await context.params;

  const task = await prisma.task.findUnique({
    where: { id },
    include: {
      client: { select: { id: true, name: true } },
      acceptanceChecks: { orderBy: { orderIndex: "asc" } },
      transaction: {
        select: {
          id: true,
          state: true,
          freelancerId: true,
          agreedAmountCents: true,
          revisionsUsed: true,
          reviewDeadlineAt: true,
          agreement: true,
        },
      },
    },
  });

  if (!task || task.isHistorical) {
    notFound();
  }

  // Strictly sanitize task before rendering (never passes maxBudgetCents or privateEvalConfig)
  const safeTask = serializeTaskForFreelancer(task);

  const myProposal = await prisma.proposal.findUnique({
    where: { taskId_freelancerId: { taskId: task.id, freelancerId: session.userId } },
    include: {
      negotiation: {
        include: {
          messages: { orderBy: { createdAt: "asc" } },
        },
      },
    },
  });

  const deliverables = Array.isArray(safeTask.deliverables)
    ? (safeTask.deliverables as string[])
    : [];

  const isWinner = task.transaction?.freelancerId === session.userId;
  const agreement = isWinner ? task.transaction?.agreement : null;
  const escrowOps =
    isWinner && task.transaction
      ? await escrow.getTransactionEscrowOperations(task.transaction.id)
      : [];
  const explorerUrl = (process.env.TACHI_EXPLORER_URL?.trim() || "https://signet.tachibtcscan.com").replace(/\/$/, "");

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
        <div className="mb-6 flex flex-wrap items-start justify-between gap-4">
          <div>
            <Link href="/freelancer" className="text-xs font-medium text-indigo-600 hover:underline">
              ← Back to Freelancer Workspace
            </Link>
            <h1 className="mt-1 text-2xl font-bold text-slate-900">{safeTask.title}</h1>
            <div className="mt-1 flex flex-wrap items-center gap-2 text-xs text-slate-500">
              <span>Client: {safeTask.clientName}</span>
              <span>·</span>
              <span>{safeTask.category}</span>
              <span>·</span>
              <span>Complexity: {safeTask.complexity}</span>
              <span>·</span>
              <span>Deadline: {new Date(safeTask.deadline).toLocaleString()}</span>
              <span>·</span>
              <span>Revision limit: {safeTask.revisionLimit}</span>
              <span>·</span>
              <span>Review window: {safeTask.reviewWindowMinutes} min</span>
            </div>
          </div>

          <span className="rounded-full border border-emerald-200 bg-emerald-50 px-3 py-1 text-xs font-bold text-emerald-800">
            {safeTask.transaction?.state ?? "PUBLISHED"}
          </span>
        </div>

        <div className="space-y-6">
          {agreement && <AgreementCard agreement={agreement} />}
          {!escrow.isSimulated && escrowOps.length > 0 && (
            <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-xs text-xs">
              <div className="font-semibold text-slate-900">
                On-Chain Escrow Receipts (Tachi / Bitcoin Signet · MockUSD Test Token)
              </div>
              <div className="mt-2 space-y-1.5">
                {escrowOps.map((op) => (
                  <div key={op.id} className="flex flex-wrap items-center justify-between gap-2">
                    <span className="font-mono">{op.operation}</span>
                    <span className="font-bold">{op.status}</span>
                    {op.txRef && (
                      <a
                        href={`${explorerUrl}/tx/${op.txRef}`}
                        target="_blank"
                        rel="noreferrer"
                        className="font-mono text-indigo-600 hover:underline"
                      >
                        {op.txRef}
                      </a>
                    )}
                  </div>
                ))}
              </div>
            </div>
          )}

          <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-xs">
            <h2 className="text-sm font-semibold text-slate-900">Requirements & Deliverables</h2>
            <p className="mt-2 whitespace-pre-wrap text-sm text-slate-700">
              {safeTask.description}
            </p>
            <ul className="mt-3 list-disc space-y-1 pl-5 text-sm text-slate-700">
              {deliverables.map((d, idx) => (
                <li key={idx}>{d}</li>
              ))}
            </ul>
          </div>

          <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-xs">
            <h2 className="text-sm font-semibold text-slate-900">
              Contractual Deterministic Acceptance Checks ({safeTask.acceptanceChecks.length})
            </h2>
            <p className="mt-0.5 text-xs text-slate-500">
              Your delivery will be evaluated deterministically against these exact checks — no hidden requirements.
            </p>
            <div className="mt-3 space-y-2.5">
              {safeTask.acceptanceChecks.map((c) => (
                <div
                  key={c.id}
                  className="rounded-lg border border-slate-200 bg-slate-50 p-3 text-xs"
                >
                  <div className="flex items-center justify-between">
                    <span className="font-semibold text-slate-900">{c.label}</span>
                    <span className="rounded border border-slate-200 bg-white px-2 py-0.5 font-mono text-[11px] text-slate-600">
                      {c.checkType}
                    </span>
                  </div>
                  <p className="mt-1 text-slate-600">{c.description}</p>
                  <pre className="mt-1.5 overflow-x-auto rounded bg-white p-2 font-mono text-[11px] text-slate-700">
                    {JSON.stringify(c.configJson)}
                  </pre>
                </div>
              ))}
            </div>
          </div>

          {!myProposal ? (
            ["PUBLISHED", "NEGOTIATING"].includes(safeTask.transaction?.state ?? "") ? (
              <ProposalForm taskId={safeTask.id} />
            ) : (
              <div className="rounded-xl border border-slate-200 bg-white p-5 text-sm text-slate-600">
                This task is no longer accepting new proposals.
              </div>
            )
          ) : (
            <div className="rounded-xl border border-indigo-200 bg-indigo-50/40 p-5 shadow-xs">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h3 className="text-sm font-semibold text-slate-900">Your Submitted Proposal</h3>
                <span className="rounded-full bg-indigo-100 px-2.5 py-0.5 text-xs font-bold text-indigo-800">
                  {myProposal.status}
                </span>
              </div>
              <div className="mt-2 text-xs text-slate-700">
                Quote: <strong>{formatCents(myProposal.proposedPriceCents)}</strong> · Estimated
                delivery: <strong>{myProposal.estimatedDays} days</strong>
              </div>
              <p className="mt-2 whitespace-pre-wrap rounded-lg bg-white p-3 text-xs text-slate-700 border border-indigo-100">
                {myProposal.pitch}
              </p>
              {myProposal.negotiation ? (
                <div className="mt-4">
                  <LiveNegotiationPanel
                    negotiationId={myProposal.negotiation.id}
                    viewerRole="FREELANCER"
                    initialData={{
                      id: myProposal.negotiation.id,
                      status: myProposal.negotiation.status,
                      roundCount: myProposal.negotiation.roundCount,
                      maxRounds: myProposal.negotiation.maxRounds,
                      currentOfferCents: myProposal.negotiation.currentOfferCents,
                      lastActorRole: myProposal.negotiation.lastActorRole,
                      transactionState: safeTask.transaction?.state ?? "NEGOTIATING",
                      messages: myProposal.negotiation.messages.map((m) => {
                        const safe = serializeNegotiationMessageForFreelancer(m);
                        return { ...safe, createdAt: safe.createdAt.toISOString() };
                      }),
                    }}
                  />
                </div>
              ) : (
                <div className="mt-3 text-xs text-slate-500">
                  Waiting for BidPilot&apos;s autonomous procurement agent to initiate negotiation.
                </div>
              )}
            </div>
          )}
        </div>
      </main>
    </div>
  );
}
