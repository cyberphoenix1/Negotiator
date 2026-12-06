"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import {
  AcceptanceCheckBuilder,
  type DraftAcceptanceCheck,
} from "@/components/AcceptanceCheckBuilder";

export default function NewTaskWizardPage() {
  const router = useRouter();
  const [step, setStep] = useState<1 | 2 | 3 | 4>(1);

  // Step 1: Scope & Budget
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [category, setCategory] = useState<"WRITING" | "DATA" | "DESIGN" | "SOFTWARE">("SOFTWARE");
  const [complexity, setComplexity] = useState<"LOW" | "MEDIUM" | "HIGH">("MEDIUM");
  const [maxBudgetDollars, setMaxBudgetDollars] = useState("1000");
  const [deadlineDays, setDeadlineDays] = useState("5");
  const [revisionLimit, setRevisionLimit] = useState("2");
  const [reviewWindowMinutes, setReviewWindowMinutes] = useState("5");
  const [deliverablesText, setDeliverablesText] = useState(
    "Structured deliverable report\nVerification notes"
  );

  // Step 2: Acceptance Checks
  const [checks, setChecks] = useState<DraftAcceptanceCheck[]>([
    {
      id: "default_1",
      checkType: "WORD_COUNT",
      label: "Minimum deliverable length",
      description: "Submission text must contain between 100 and 3000 words.",
      configJson: { minWords: 100, maxWords: 3000 },
      required: true,
    },
    {
      id: "default_2",
      checkType: "REGEX_NOT_MATCH",
      label: "No unfinished placeholders",
      description: "Must not contain TODO, FIXME, or TBD markers.",
      configJson: { pattern: "\\b(TODO|FIXME|TBD)\\b", flags: "i" },
      required: true,
    },
    {
      id: "default_3",
      checkType: "BEFORE_DEADLINE",
      label: "Delivered before deadline",
      description: "Submission must be received on or before the agreed deadline.",
      configJson: {},
      required: true,
    },
  ]);

  // Step 3: Private Eval Config & Commission Ack
  const [internalNotes, setInternalNotes] = useState(
    "Prefer reliable specialists. Weigh quality and on-time delivery alongside price savings."
  );
  const [priorityBias, setPriorityBias] = useState<"BALANCED" | "QUALITY_FIRST" | "COST_SENSITIVE">(
    "BALANCED"
  );
  const [qualityWeight, setQualityWeight] = useState(0.45);
  const [reliabilityWeight, setReliabilityWeight] = useState(0.35);
  const [priceWeight, setPriceWeight] = useState(0.2);
  const [commissionAcknowledged, setCommissionAcknowledged] = useState(false);

  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [isSimulatedEscrow, setIsSimulatedEscrow] = useState(false);

  useEffect(() => {
    fetch("/api/health")
      .then((r) => r.json())
      .then((d) => setIsSimulatedEscrow(Boolean(d.simulatedEscrow)))
      .catch(() => {});
  }, []);

  const maxBudgetCents = Math.round((Number(maxBudgetDollars) || 0) * 100);
  const deliverables = deliverablesText
    .split("\n")
    .map((s) => s.trim())
    .filter(Boolean);

  async function submitTask(fundAndPublish: boolean) {
    setError(null);
    if (fundAndPublish && !commissionAcknowledged) {
      setError("You must acknowledge the 10% savings commission before funding simulated escrow.");
      return;
    }
    setSubmitting(true);
    try {
      const deadline = new Date(
        Date.now() + Math.max(1, Number(deadlineDays) || 3) * 86_400_000
      ).toISOString();

      const res = await fetch("/api/tasks", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          title,
          description,
          category,
          complexity,
          deliverables,
          maxBudgetCents,
          deadline,
          revisionLimit: Number(revisionLimit) || 2,
          reviewWindowMinutes: Number(reviewWindowMinutes) || 5,
          commissionAcknowledged,
          acceptanceChecks: checks.map((c) => ({
            checkType: c.checkType,
            label: c.label,
            description: c.description,
            configJson: c.configJson,
            required: c.required,
          })),
          privateEvalConfig: {
            internalNotes,
            weights: {
              quality: qualityWeight,
              reliability: reliabilityWeight,
              price: priceWeight,
            },
            priorityBias,
          },
          fundAndPublish,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error || "Failed to create task");
        return;
      }
      router.push(`/client/tasks/${data.task.id}`);
      router.refresh();
    } catch {
      setError("Network error creating task");
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="min-h-screen bg-slate-50">
      <div className="mx-auto max-w-4xl px-4 py-8 sm:px-6 lg:px-8">
        <div className="mb-6 flex items-center justify-between">
          <div>
            <Link href="/client" className="text-xs font-medium text-indigo-600 hover:underline">
              ← Back to Client Dashboard
            </Link>
            <h1 className="mt-1 text-2xl font-bold text-slate-900">
              Delegate Procurement Task
            </h1>
            <p className="text-sm text-slate-600">
              Configure scope, contractual deterministic checks, and private agent criteria.
            </p>
          </div>
          {isSimulatedEscrow && (
            <span className="rounded-full border border-amber-300 bg-amber-50 px-3 py-1 text-xs font-semibold text-amber-800">
              Simulated escrow, no real funds
            </span>
          )}
        </div>

        {/* Stepper */}
        <div className="mb-6 grid grid-cols-4 gap-2">
          {[
            { n: 1, label: "1. Scope & Budget" },
            { n: 2, label: "2. Acceptance Checks" },
            { n: 3, label: "3. Private & Terms" },
            { n: 4, label: "4. Review & Fund" },
          ].map((s) => (
            <button
              key={s.n}
              type="button"
              onClick={() => setStep(s.n as 1 | 2 | 3 | 4)}
              className={`rounded-lg border px-3 py-2 text-left text-xs font-semibold transition ${
                step === s.n
                  ? "border-indigo-600 bg-indigo-600 text-white"
                  : "border-slate-200 bg-white text-slate-600 hover:bg-slate-50"
              }`}
            >
              {s.label}
            </button>
          ))}
        </div>

        {error && (
          <div className="mb-4 rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">
            {error}
          </div>
        )}

        <div className="rounded-xl border border-slate-200 bg-white p-6 shadow-sm">
          {step === 1 && (
            <div className="space-y-4">
              <h2 className="text-base font-semibold text-slate-900">Task Scope & Budget</h2>
              <div>
                <label className="block text-sm font-medium text-slate-700">Task Title</label>
                <input
                  type="text"
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  placeholder="e.g. Build Deterministic Webhook Signature Verifier"
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                />
              </div>

              <div>
                <label className="block text-sm font-medium text-slate-700">Description</label>
                <textarea
                  rows={4}
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  placeholder="Describe the objective, technical context, and quality expectations..."
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                />
              </div>

              <div className="grid gap-4 sm:grid-cols-3">
                <div>
                  <label className="block text-sm font-medium text-slate-700">Category</label>
                  <select
                    value={category}
                    onChange={(e) =>
                      setCategory(e.target.value as "WRITING" | "DATA" | "DESIGN" | "SOFTWARE")
                    }
                    className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                  >
                    <option value="SOFTWARE">SOFTWARE</option>
                    <option value="DATA">DATA</option>
                    <option value="WRITING">WRITING</option>
                    <option value="DESIGN">DESIGN</option>
                  </select>
                </div>

                <div>
                  <label className="block text-sm font-medium text-slate-700">Complexity</label>
                  <select
                    value={complexity}
                    onChange={(e) => setComplexity(e.target.value as "LOW" | "MEDIUM" | "HIGH")}
                    className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                  >
                    <option value="LOW">LOW</option>
                    <option value="MEDIUM">MEDIUM</option>
                    <option value="HIGH">HIGH</option>
                  </select>
                </div>

                <div>
                  <label className="block text-sm font-medium text-slate-700">
                    Max Budget (USD — Private!)
                  </label>
                  <input
                    type="number"
                    min={10}
                    step={1}
                    value={maxBudgetDollars}
                    onChange={(e) => setMaxBudgetDollars(e.target.value)}
                    className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                  />
                  <span className="mt-1 block text-[11px] text-slate-500">
                    Never shared with freelancers. Stored as {maxBudgetCents} cents.
                  </span>
                </div>
              </div>

              <div className="grid gap-4 sm:grid-cols-3">
                <div>
                  <label className="block text-sm font-medium text-slate-700">
                    Deadline (Days from now)
                  </label>
                  <input
                    type="number"
                    min={1}
                    max={90}
                    value={deadlineDays}
                    onChange={(e) => setDeadlineDays(e.target.value)}
                    className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                  />
                </div>
                <div>
                  <label className="block text-sm font-medium text-slate-700">Revision Limit</label>
                  <input
                    type="number"
                    min={0}
                    max={10}
                    value={revisionLimit}
                    onChange={(e) => setRevisionLimit(e.target.value)}
                    className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                  />
                </div>
                <div>
                  <label className="block text-sm font-medium text-slate-700">
                    Review Window (Minutes)
                  </label>
                  <input
                    type="number"
                    min={1}
                    max={10080}
                    value={reviewWindowMinutes}
                    onChange={(e) => setReviewWindowMinutes(e.target.value)}
                    className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                  />
                  <span className="mt-1 block text-[11px] text-slate-500">
                    Auto-approves if silent past window (short values supported for demo).
                  </span>
                </div>
              </div>

              <div>
                <label className="block text-sm font-medium text-slate-700">
                  Deliverables (one per line — visible to freelancers)
                </label>
                <textarea
                  rows={3}
                  value={deliverablesText}
                  onChange={(e) => setDeliverablesText(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                />
              </div>

              <div className="flex justify-end pt-2">
                <button
                  type="button"
                  onClick={() => setStep(2)}
                  className="rounded-lg bg-indigo-600 px-5 py-2 text-sm font-semibold text-white hover:bg-indigo-700"
                >
                  Next: Acceptance Checks →
                </button>
              </div>
            </div>
          )}

          {step === 2 && (
            <div className="space-y-4">
              <div>
                <h2 className="text-base font-semibold text-slate-900">
                  Layer A: Contractual Acceptance Checks
                </h2>
                <p className="text-xs text-slate-600">
                  These checks are visible to freelancers before they agree and are executed
                  deterministically upon delivery.
                </p>
              </div>

              <AcceptanceCheckBuilder checks={checks} onChange={setChecks} />

              <div className="flex justify-between pt-2">
                <button
                  type="button"
                  onClick={() => setStep(1)}
                  className="rounded-lg border border-slate-300 px-4 py-2 text-sm font-medium text-slate-700"
                >
                  ← Back
                </button>
                <button
                  type="button"
                  onClick={() => setStep(3)}
                  className="rounded-lg bg-indigo-600 px-5 py-2 text-sm font-semibold text-white hover:bg-indigo-700"
                >
                  Next: Private Config & Commission →
                </button>
              </div>
            </div>
          )}

          {step === 3 && (
            <div className="space-y-5">
              <div>
                <h2 className="text-base font-semibold text-slate-900">
                  Layer B: Private Evaluation Config (Client & Agent Only)
                </h2>
                <p className="text-xs text-slate-600">
                  Never serialized or shown to freelancers. Guides the Gemini procurement agent.
                </p>
              </div>

              <div>
                <label className="block text-sm font-medium text-slate-700">
                  Internal Agent Notes
                </label>
                <textarea
                  rows={3}
                  value={internalNotes}
                  onChange={(e) => setInternalNotes(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                />
              </div>

              <div className="grid gap-4 sm:grid-cols-4">
                <div>
                  <label className="block text-xs font-medium text-slate-700">Priority Bias</label>
                  <select
                    value={priorityBias}
                    onChange={(e) =>
                      setPriorityBias(
                        e.target.value as "BALANCED" | "QUALITY_FIRST" | "COST_SENSITIVE"
                      )
                    }
                    className="mt-1 w-full rounded-lg border border-slate-300 px-2.5 py-2 text-sm"
                  >
                    <option value="BALANCED">BALANCED</option>
                    <option value="QUALITY_FIRST">QUALITY_FIRST</option>
                    <option value="COST_SENSITIVE">COST_SENSITIVE</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700">Quality Weight</label>
                  <input
                    type="number"
                    step={0.05}
                    min={0}
                    max={1}
                    value={qualityWeight}
                    onChange={(e) => setQualityWeight(Number(e.target.value))}
                    className="mt-1 w-full rounded-lg border border-slate-300 px-2.5 py-2 text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700">
                    Reliability Weight
                  </label>
                  <input
                    type="number"
                    step={0.05}
                    min={0}
                    max={1}
                    value={reliabilityWeight}
                    onChange={(e) => setReliabilityWeight(Number(e.target.value))}
                    className="mt-1 w-full rounded-lg border border-slate-300 px-2.5 py-2 text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700">Price Weight</label>
                  <input
                    type="number"
                    step={0.05}
                    min={0}
                    max={1}
                    value={priceWeight}
                    onChange={(e) => setPriceWeight(Number(e.target.value))}
                    className="mt-1 w-full rounded-lg border border-slate-300 px-2.5 py-2 text-sm"
                  />
                </div>
              </div>

              {/* Mandatory Commission Disclosure */}
              <div className="rounded-xl border border-amber-200 bg-amber-50 p-4">
                <h3 className="text-sm font-semibold text-amber-900">
                  Agent Commission Policy (10% of Negotiated Savings)
                </h3>
                <p className="mt-1 text-xs text-amber-800">
                  BidPilot charges a static <strong>10% commission</strong> on negotiated savings (
                  <code>Savings = MaxBudget − AgreedPrice</code>). Example: if Max Budget is{" "}
                  <strong>${(maxBudgetCents / 100).toFixed(2)}</strong> and the agent settles at{" "}
                  <strong>${((maxBudgetCents * 0.7) / 100).toFixed(2)}</strong>, Savings ={" "}
                  <strong>${((maxBudgetCents * 0.3) / 100).toFixed(2)}</strong>, Agent Commission ={" "}
                  <strong>${((maxBudgetCents * 0.03) / 100).toFixed(2)}</strong>, and Client Refund ={" "}
                  <strong>${((maxBudgetCents * 0.27) / 100).toFixed(2)}</strong>. Commission is paid
                  ONLY upon successful settlement (never on cancellations or unresolved disputes).
                </p>
                <label className="mt-3 flex items-center gap-2 text-sm font-medium text-amber-950">
                  <input
                    type="checkbox"
                    checked={commissionAcknowledged}
                    onChange={(e) => setCommissionAcknowledged(e.target.checked)}
                  />
                  I acknowledge the 10% savings commission terms (required before funding escrow).
                </label>
              </div>

              <div className="flex justify-between pt-2">
                <button
                  type="button"
                  onClick={() => setStep(2)}
                  className="rounded-lg border border-slate-300 px-4 py-2 text-sm font-medium text-slate-700"
                >
                  ← Back
                </button>
                <button
                  type="button"
                  onClick={() => setStep(4)}
                  className="rounded-lg bg-indigo-600 px-5 py-2 text-sm font-semibold text-white hover:bg-indigo-700"
                >
                  Next: Review & Fund →
                </button>
              </div>
            </div>
          )}

          {step === 4 && (
            <div className="space-y-5">
              <h2 className="text-base font-semibold text-slate-900">Review & Simulated Funding</h2>

              <div className="grid gap-4 rounded-lg border border-slate-200 bg-slate-50 p-4 text-sm sm:grid-cols-2">
                <div>
                  <div className="text-xs text-slate-500">Title</div>
                  <div className="font-semibold text-slate-900">{title || "(Missing title)"}</div>
                </div>
                <div>
                  <div className="text-xs text-slate-500">Category / Complexity</div>
                  <div className="font-semibold text-slate-900">
                    {category} · {complexity}
                  </div>
                </div>
                <div>
                  <div className="text-xs text-slate-500">Private Max Budget</div>
                  <div className="font-semibold text-slate-900">
                    ${(maxBudgetCents / 100).toFixed(2)} (Simulated Escrow)
                  </div>
                </div>
                <div>
                  <div className="text-xs text-slate-500">Terms</div>
                  <div className="font-semibold text-slate-900">
                    {checks.length} checks · {revisionLimit} revisions · {reviewWindowMinutes}m review
                  </div>
                </div>
              </div>

              <div className="rounded-lg border border-slate-200 p-4">
                <div className="text-xs font-semibold uppercase tracking-wide text-slate-500">
                  Commission Acknowledgement
                </div>
                <div className="mt-1 text-sm">
                  {commissionAcknowledged ? (
                    <span className="font-semibold text-emerald-700">
                      ✓ Acknowledged (10% of negotiated savings upon settlement)
                    </span>
                  ) : (
                    <span className="font-semibold text-amber-700">
                      Not yet acknowledged — required to fund simulated escrow
                    </span>
                  )}
                </div>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-3 pt-2">
                <button
                  type="button"
                  onClick={() => setStep(3)}
                  className="rounded-lg border border-slate-300 px-4 py-2 text-sm font-medium text-slate-700"
                >
                  ← Back
                </button>
                <div className="flex flex-wrap gap-3">
                  <button
                    type="button"
                    disabled={submitting}
                    onClick={() => submitTask(false)}
                    className="rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50"
                  >
                    Save Draft (CREATED)
                  </button>
                  <button
                    type="button"
                    disabled={submitting || !commissionAcknowledged}
                    onClick={() => submitTask(true)}
                    className="rounded-lg bg-indigo-600 px-5 py-2 text-sm font-semibold text-white hover:bg-indigo-700 disabled:opacity-50"
                  >
                    {submitting ? "Processing..." : "Create, Fund Simulated Escrow & Publish"}
                  </button>
                </div>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
