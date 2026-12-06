"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";

interface Props {
  taskId: string;
}

export function ProposalForm({ taskId }: Props) {
  const router = useRouter();
  const [priceDollars, setPriceDollars] = useState("750");
  const [estimatedDays, setEstimatedDays] = useState("3");
  const [pitch, setPitch] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    const proposedPriceCents = Math.round((Number(priceDollars) || 0) * 100);
    if (proposedPriceCents <= 0) {
      setError("Proposed price must be positive.");
      return;
    }
    setSubmitting(true);
    try {
      const res = await fetch(`/api/tasks/${taskId}/proposals`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          proposedPriceCents,
          estimatedDays: Number(estimatedDays) || 3,
          pitch,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error || "Failed to submit proposal");
        return;
      }
      router.refresh();
    } catch {
      setError("Network error submitting proposal");
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <form
      onSubmit={handleSubmit}
      className="rounded-xl border border-slate-200 bg-white p-5 shadow-xs space-y-4"
    >
      <div>
        <h3 className="text-sm font-semibold text-slate-900">Submit Proposal</h3>
        <p className="text-xs text-slate-500">
          Your proposal goes to BidPilot&apos;s autonomous procurement agent for review & live negotiation.
        </p>
      </div>

      {error && (
        <div className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700">
          {error}
        </div>
      )}

      <div className="grid gap-4 sm:grid-cols-2">
        <div>
          <label className="block text-xs font-medium text-slate-700">
            Proposed Price (USD)
          </label>
          <input
            type="number"
            min={1}
            step={1}
            required
            value={priceDollars}
            onChange={(e) => setPriceDollars(e.target.value)}
            className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
          />
        </div>
        <div>
          <label className="block text-xs font-medium text-slate-700">
            Estimated Delivery (Days)
          </label>
          <input
            type="number"
            min={1}
            max={90}
            required
            value={estimatedDays}
            onChange={(e) => setEstimatedDays(e.target.value)}
            className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
          />
        </div>
      </div>

      <div>
        <label className="block text-xs font-medium text-slate-700">
          Approach & Justification
        </label>
        <textarea
          rows={4}
          required
          minLength={10}
          value={pitch}
          onChange={(e) => setPitch(e.target.value)}
          placeholder="Explain your approach, relevant experience, and how you will satisfy every deterministic acceptance check..."
          className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
        />
      </div>

      <button
        type="submit"
        disabled={submitting}
        className="rounded-lg bg-emerald-600 px-5 py-2 text-sm font-semibold text-white hover:bg-emerald-700 disabled:opacity-50"
      >
        {submitting ? "Submitting..." : "Submit Proposal"}
      </button>
    </form>
  );
}
