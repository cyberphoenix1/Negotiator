"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";

interface Props {
  taskId: string;
  state: string;
  maxBudgetCents: number;
  commissionAcknowledged: boolean;
  hasLockedAgreement: boolean;
  isSimulatedEscrow: boolean;
}

export function ClientTaskActions({
  taskId,
  state,
  maxBudgetCents,
  commissionAcknowledged,
  hasLockedAgreement,
  isSimulatedEscrow,
}: Props) {
  const router = useRouter();
  const [ack, setAck] = useState(commissionAcknowledged);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function runAction(url: string, body?: object) {
    setError(null);
    setLoading(true);
    try {
      const res = await fetch(url, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: body ? JSON.stringify(body) : undefined,
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error || "Action failed");
        return;
      }
      router.refresh();
    } catch {
      setError("Network error");
    } finally {
      setLoading(false);
    }
  }

  const canCancel =
    !hasLockedAgreement && ["CREATED", "FUNDED", "PUBLISHED", "NEGOTIATING"].includes(state);

  return (
    <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-xs">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="text-sm font-semibold text-slate-900">Escrow & Lifecycle Actions</h3>
        {isSimulatedEscrow && (
          <span className="rounded-full border border-amber-300 bg-amber-50 px-2.5 py-0.5 text-[11px] font-medium text-amber-800">
            Simulated escrow, no real funds
          </span>
        )}
      </div>

      {error && (
        <div className="mt-3 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700">
          {error}
        </div>
      )}

      {state === "CREATED" && (
        <div className="mt-4 space-y-3 rounded-lg border border-amber-200 bg-amber-50/70 p-4">
          <div className="text-xs text-amber-900">
            Fund simulated escrow with{" "}
            <strong>${(maxBudgetCents / 100).toFixed(2)}</strong> before publishing. BidPilot
            earns a static <strong>10% commission</strong> on negotiated savings upon settlement.
          </div>
          <label className="flex items-center gap-2 text-xs font-medium text-amber-950">
            <input
              type="checkbox"
              checked={ack}
              onChange={(e) => setAck(e.target.checked)}
            />
            I acknowledge the 10% savings commission terms.
          </label>
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              disabled={loading || !ack}
              onClick={() =>
                runAction(`/api/tasks/${taskId}/fund`, {
                  commissionAcknowledged: true,
                  publishImmediately: true,
                })
              }
              className="rounded-lg bg-indigo-600 px-4 py-2 text-xs font-semibold text-white hover:bg-indigo-700 disabled:opacity-50"
            >
              {loading ? "Processing..." : "Fund Simulated Escrow & Publish"}
            </button>
            <button
              type="button"
              disabled={loading || !ack}
              onClick={() =>
                runAction(`/api/tasks/${taskId}/fund`, {
                  commissionAcknowledged: true,
                  publishImmediately: false,
                })
              }
              className="rounded-lg border border-indigo-300 bg-white px-4 py-2 text-xs font-semibold text-indigo-700 hover:bg-indigo-50 disabled:opacity-50"
            >
              Fund Only (FUNDED)
            </button>
          </div>
        </div>
      )}

      {state === "FUNDED" && (
        <div className="mt-4 flex flex-wrap gap-3">
          <button
            type="button"
            disabled={loading}
            onClick={() => runAction(`/api/tasks/${taskId}/publish`)}
            className="rounded-lg bg-indigo-600 px-4 py-2 text-xs font-semibold text-white hover:bg-indigo-700 disabled:opacity-50"
          >
            Publish to Freelancers (PUBLISHED)
          </button>
        </div>
      )}

      {canCancel && (
        <div className="mt-4 border-t border-slate-100 pt-3">
          <button
            type="button"
            disabled={loading}
            onClick={() => runAction(`/api/tasks/${taskId}/cancel`)}
            className="rounded-lg border border-red-200 bg-red-50 px-3 py-1.5 text-xs font-semibold text-red-700 hover:bg-red-100 disabled:opacity-50"
          >
            Cancel Task & Refund Simulated Escrow (0 Commission)
          </button>
        </div>
      )}

      {hasLockedAgreement && (
        <p className="mt-3 text-xs text-slate-500">
          Funds are reserved under a locked SHA-256 agreement and cannot be withdrawn by the client.
        </p>
      )}
    </div>
  );
}
