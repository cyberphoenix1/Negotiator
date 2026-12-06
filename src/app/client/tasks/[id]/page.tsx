import Link from "next/link";
import { notFound } from "next/navigation";
import { requirePageSession } from "@/modules/auth/guards";
import { Navbar } from "@/components/Navbar";
import { ClientTaskActions } from "@/components/ClientTaskActions";
import { FreelancerScoreCard } from "@/components/FreelancerScoreCard";
import { AgreementCard } from "@/components/AgreementCard";
import { LiveNegotiationPanel } from "@/components/LiveNegotiationPanel";
import { StartNegotiationButton } from "@/components/StartNegotiationButton";
import { prisma } from "@/lib/db";
import { getEscrowProvider } from "@/modules/escrow";
import { formatCents } from "@/modules/escrow/money";

export default async function ClientTaskDetailPage(context: {
  params: Promise<{ id: string }>;
}) {
  const session = await requirePageSession(["CLIENT"]);
  const { id } = await context.params;

  const task = await prisma.task.findUnique({
    where: { id },
    include: {
      acceptanceChecks: { orderBy: { orderIndex: "asc" } },
      privateEvalConfig: true,
      transaction: {
        include: {
          events: { orderBy: { createdAt: "desc" } },
          agreement: true,
        },
      },
      proposals: {
        include: {
          freelancer: {
            select: {
              id: true,
              name: true,
              freelancerProfile: { include: { reputationScores: true } },
            },
          },
          negotiation: {
            include: {
              messages: { orderBy: { createdAt: "asc" } },
              activityLogs: { orderBy: { createdAt: "desc" } },
            },
          },
        },
        orderBy: { createdAt: "desc" },
      },
    },
  });

  if (!task || task.clientId !== session.userId) {
    notFound();
  }

  const escrow = getEscrowProvider();
  const txn = task.transaction;
  const ledgerEntries = txn ? await escrow.getTransactionLedgerEntries(txn.id) : [];
  const escrowOps = txn ? await escrow.getTransactionEscrowOperations(txn.id) : [];
  const explorerUrl = (process.env.TACHI_EXPLORER_URL?.trim() || "https://signet.tachibtcscan.com").replace(/\/$/, "");
  const escrowContractAddr = process.env.TACHI_ESCROW_ADDRESS?.trim();
  const state = txn?.state ?? "CREATED";
  const deliverables = Array.isArray(task.deliverablesJson)
    ? (task.deliverablesJson as string[])
    : [];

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
        <div className="mb-6 flex flex-wrap items-start justify-between gap-4">
          <div>
            <Link href="/client" className="text-xs font-medium text-indigo-600 hover:underline">
              ← Back to Client Dashboard
            </Link>
            <h1 className="mt-1 text-2xl font-bold text-slate-900">{task.title}</h1>
            <div className="mt-1 flex flex-wrap items-center gap-2 text-xs text-slate-500">
              <span>{task.category}</span>
              <span>·</span>
              <span>Complexity: {task.complexity}</span>
              <span>·</span>
              <span>Deadline: {new Date(task.deadline).toLocaleString()}</span>
              <span>·</span>
              <span>Revisions: {txn?.revisionsUsed ?? 0}/{task.revisionLimit}</span>
              <span>·</span>
              <span>Review window: {task.reviewWindowMinutes} min</span>
            </div>
          </div>

          <div className="flex flex-col items-end gap-1">
            <span className="rounded-full bg-indigo-100 px-3 py-1 text-xs font-bold text-indigo-800">
              {state}
            </span>
            <span className="text-xs text-slate-500">
              Private Max Budget: <strong>{formatCents(task.maxBudgetCents)}</strong>
            </span>
          </div>
        </div>

        <div className="grid gap-6 lg:grid-cols-12">
          <div className="space-y-6 lg:col-span-7">
            {txn?.agreement && <AgreementCard agreement={txn.agreement} />}

            <ClientTaskActions
              taskId={task.id}
              state={state}
              maxBudgetCents={task.maxBudgetCents}
              commissionAcknowledged={task.commissionAcknowledged}
              hasLockedAgreement={Boolean(txn?.agreement)}
              isSimulatedEscrow={escrow.isSimulated}
            />

            <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-xs">
              <h2 className="text-sm font-semibold text-slate-900">
                Incoming Proposals ({task.proposals.length})
              </h2>
              <div className="mt-3 space-y-3">
                {task.proposals.length === 0 ? (
                  <p className="text-xs text-slate-500">
                    No freelancer proposals submitted yet.
                  </p>
                ) : (
                  task.proposals.map((p) => (
                    <div
                      key={p.id}
                      className="rounded-lg border border-slate-200 bg-slate-50 p-3.5 text-xs space-y-2.5"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div>
                          <span className="text-sm font-bold text-slate-900">
                            {p.freelancer.name}
                          </span>
                          <span className="ml-2 text-slate-500">
                            Quote: <strong>{formatCents(p.proposedPriceCents)}</strong> ·{" "}
                            {p.estimatedDays}d
                          </span>
                        </div>
                        <span className="rounded-full bg-indigo-100 px-2.5 py-0.5 text-[11px] font-bold text-indigo-800">
                          {p.status}
                        </span>
                      </div>
                      <p className="text-slate-700">{p.pitch}</p>
                      <FreelancerScoreCard
                        scores={p.freelancer.freelancerProfile?.reputationScores ?? []}
                        compact
                      />
                      {p.status === "PENDING" && state === "PUBLISHED" && (
                        <div className="flex justify-end pt-1">
                          <StartNegotiationButton proposalId={p.id} />
                        </div>
                      )}
                      {p.negotiation && (
                        <div className="pt-2">
                          <LiveNegotiationPanel
                            negotiationId={p.negotiation.id}
                            viewerRole="CLIENT"
                            initialData={{
                              id: p.negotiation.id,
                              status: p.negotiation.status,
                              roundCount: p.negotiation.roundCount,
                              maxRounds: p.negotiation.maxRounds,
                              currentOfferCents: p.negotiation.currentOfferCents,
                              lastActorRole: p.negotiation.lastActorRole,
                              transactionState: state,
                              messages: p.negotiation.messages.map((m) => ({
                                ...m,
                                createdAt: m.createdAt.toISOString(),
                              })),
                              activityLogs: p.negotiation.activityLogs.map((l) => ({
                                ...l,
                                createdAt: l.createdAt.toISOString(),
                              })),
                            }}
                          />
                        </div>
                      )}
                    </div>
                  ))
                )}
              </div>
            </div>

            <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-xs">
              <h2 className="text-sm font-semibold text-slate-900">Task Description & Deliverables</h2>
              <p className="mt-2 whitespace-pre-wrap text-sm text-slate-700">{task.description}</p>
              <ul className="mt-3 list-disc space-y-1 pl-5 text-sm text-slate-700">
                {deliverables.map((d, idx) => (
                  <li key={idx}>{d}</li>
                ))}
              </ul>
            </div>

            <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-xs">
              <h2 className="text-sm font-semibold text-slate-900">
                Layer A: Contractual Deterministic Acceptance Checks ({task.acceptanceChecks.length})
              </h2>
              <p className="mt-0.5 text-xs text-slate-500">
                Visible to freelancers before accepting; enforced deterministically upon delivery.
              </p>
              <div className="mt-3 space-y-2.5">
                {task.acceptanceChecks.map((c) => (
                  <div
                    key={c.id}
                    className="rounded-lg border border-slate-200 bg-slate-50 p-3 text-xs"
                  >
                    <div className="flex items-center justify-between">
                      <span className="font-semibold text-slate-900">{c.label}</span>
                      <span className="rounded bg-white px-2 py-0.5 font-mono text-[11px] text-slate-600 border border-slate-200">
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
          </div>

          <div className="space-y-6 lg:col-span-5">
            <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-xs">
              <div className="flex items-center justify-between">
                <h2 className="text-sm font-semibold text-slate-900">
                  Layer B: Private Eval Config
                </h2>
                <span className="rounded bg-slate-900 px-2 py-0.5 text-[10px] font-bold text-white">
                  CLIENT ONLY
                </span>
              </div>
              <div className="mt-3 space-y-2 text-xs text-slate-700">
                <div>
                  <span className="font-semibold">Priority Bias:</span>{" "}
                  {task.privateEvalConfig?.priorityBias ?? "BALANCED"}
                </div>
                <div>
                  <span className="font-semibold">Weights:</span>{" "}
                  <code className="rounded bg-slate-100 px-1.5 py-0.5">
                    {JSON.stringify(task.privateEvalConfig?.weightsJson ?? {})}
                  </code>
                </div>
                <div>
                  <span className="font-semibold">Internal Notes:</span>
                  <p className="mt-1 rounded bg-slate-50 p-2 text-slate-600">
                    {task.privateEvalConfig?.internalNotes || "None"}
                  </p>
                </div>
              </div>
            </div>

            <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-xs">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h2 className="text-sm font-semibold text-slate-900">
                  {escrow.isSimulated ? "Simulated Escrow Ledger" : "Tachi On-Chain Escrow"} ({escrow.isSimulated ? ledgerEntries.length : escrowOps.length})
                </h2>
                <span className="text-[11px] font-medium text-slate-500">
                  {escrow.providerName}
                </span>
              </div>
              {!escrow.isSimulated && escrowContractAddr && (
                <div className="mt-2 text-[11px] text-slate-600">
                  Contract:{" "}
                  <a
                    href={`${explorerUrl}/address/${escrowContractAddr}`}
                    target="_blank"
                    rel="noreferrer"
                    className="font-mono text-indigo-600 hover:underline"
                  >
                    {escrowContractAddr}
                  </a>
                </div>
              )}
              {escrowOps.length > 0 && (
                <div className="mt-3 space-y-2">
                  {escrowOps.map((op) => (
                    <div
                      key={op.id}
                      className="rounded-lg border border-slate-200 bg-slate-50 p-2.5 text-xs"
                    >
                      <div className="flex items-center justify-between">
                        <span className="font-semibold text-slate-800">{op.operation}</span>
                        <span
                          className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${
                            op.status === "CONFIRMED"
                              ? "bg-emerald-100 text-emerald-800"
                              : op.status === "PENDING"
                              ? "bg-amber-100 text-amber-800"
                              : "bg-red-100 text-red-800"
                          }`}
                        >
                          {op.status}
                        </span>
                      </div>
                      {op.txRef && (
                        <a
                          href={`${explorerUrl}/tx/${op.txRef}`}
                          target="_blank"
                          rel="noreferrer"
                          className="mt-1 block break-all font-mono text-[11px] text-indigo-600 hover:underline"
                        >
                          tx: {op.txRef}
                        </a>
                      )}
                    </div>
                  ))}
                </div>
              )}
              <div className="mt-3 space-y-2">
                {ledgerEntries.length === 0 ? (
                  <p className="text-xs text-slate-500">No ledger entries yet.</p>
                ) : (
                  ledgerEntries.map((entry) => (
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

            <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-xs">
              <h2 className="text-sm font-semibold text-slate-900">
                State Audit Trail ({txn?.events.length ?? 0})
              </h2>
              <div className="mt-3 space-y-2">
                {txn?.events.map((ev) => (
                  <div
                    key={ev.id}
                    className="border-l-2 border-indigo-400 pl-3 text-xs text-slate-700"
                  >
                    <div className="font-semibold">
                      {ev.fromState ? `${ev.fromState} → ${ev.toState}` : ev.toState}
                    </div>
                    <div className="text-slate-600">{ev.reason}</div>
                    <div className="text-[11px] text-slate-400">
                      {ev.actorRole} · {new Date(ev.createdAt).toLocaleString()}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </div>
      </main>
    </div>
  );
}
