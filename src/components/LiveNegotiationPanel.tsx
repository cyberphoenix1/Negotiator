"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";

interface NegotiationMsg {
  id: string;
  roundNumber: number;
  senderRole: "AGENT" | "FREELANCER" | "SYSTEM";
  action: string;
  offerPriceCents: number | null;
  publicMessage: string;
  privateReasoning?: string | null;
  createdAt: string;
}

interface ActivityLogItem {
  id: string;
  eventType: string;
  summary: string;
  privateReasoning?: string | null;
  createdAt: string;
}

interface StreamPayload {
  id: string;
  status: string;
  roundCount: number;
  maxRounds: number;
  currentOfferCents: number | null;
  lastActorRole: string | null;
  transactionState: string;
  messages: NegotiationMsg[];
  activityLogs?: ActivityLogItem[];
}

interface Props {
  negotiationId: string;
  viewerRole: "CLIENT" | "FREELANCER" | "ADMIN";
  initialData: StreamPayload;
}

function fmtUsd(cents: number | null | undefined) {
  if (cents === null || cents === undefined) return "—";
  return `$${(cents / 100).toLocaleString("en-US", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;
}

export function LiveNegotiationPanel({ negotiationId, viewerRole, initialData }: Props) {
  const router = useRouter();
  const [data, setData] = useState<StreamPayload>(initialData);
  const [connected, setConnected] = useState(false);

  // Freelancer turn controls
  const [counterDollars, setCounterDollars] = useState(
    initialData.currentOfferCents
      ? String(Math.round((initialData.currentOfferCents / 100) * 1.1))
      : "800"
  );
  const [message, setMessage] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const es = new EventSource(`/api/negotiations/${negotiationId}/stream`);
    es.onopen = () => setConnected(true);
    es.onmessage = (event) => {
      try {
        const parsed = JSON.parse(event.data) as StreamPayload;
        setData((prev) => {
          if (prev.status !== parsed.status && parsed.status !== "ACTIVE") {
            router.refresh();
          }
          return parsed;
        });
      } catch {
        // ignore parse errors
      }
    };
    es.onerror = () => {
      setConnected(false);
    };
    return () => {
      es.close();
    };
  }, [negotiationId, router]);

  async function submitTurn(action: "ACCEPT" | "REJECT" | "COUNTER") {
    setError(null);
    setSubmitting(true);
    try {
      const priceCents =
        action === "COUNTER" ? Math.round((Number(counterDollars) || 0) * 100) : undefined;
      if (action === "COUNTER" && (!priceCents || priceCents <= 0)) {
        setError("Enter a valid positive counter price in USD.");
        return;
      }

      const res = await fetch(`/api/negotiations/${negotiationId}/respond`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action,
          priceCents,
          message:
            message.trim() ||
            (action === "ACCEPT"
              ? "I accept this offer and terms."
              : action === "REJECT"
                ? "I cannot accept this offer."
                : `Counter-proposing ${fmtUsd(priceCents)}.`),
        }),
      });
      const json = await res.json();
      if (!res.ok) {
        setError(json.error || "Failed to send response");
        return;
      }
      setMessage("");
      router.refresh();
    } catch {
      setError("Network error sending turn");
    } finally {
      setSubmitting(false);
    }
  }

  const lastAgentOffer = [...data.messages]
    .reverse()
    .find((m) => m.senderRole === "AGENT" && m.offerPriceCents !== null);

  return (
    <div className="space-y-4">
      <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-xs">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-3">
          <div>
            <h3 className="text-sm font-semibold text-slate-900">
              Live Autonomous Negotiation
            </h3>
            <p className="text-xs text-slate-500">
              Round {data.roundCount}/{data.maxRounds} · Current Offer:{" "}
              <strong>{fmtUsd(data.currentOfferCents)}</strong>
            </p>
          </div>
          <div className="flex items-center gap-2">
            <span
              className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-semibold ${connected ? "bg-emerald-50 text-emerald-700" : "bg-slate-100 text-slate-600"
                }`}
            >
              <span
                className={`h-1.5 w-1.5 rounded-full ${connected ? "bg-emerald-500 animate-pulse" : "bg-slate-400"
                  }`}
              />
              {connected ? "LIVE STREAM" : "CONNECTING"}
            </span>
            <span
              className={`rounded-full px-2.5 py-0.5 text-xs font-bold ${data.status === "AGREED"
                  ? "bg-emerald-100 text-emerald-800"
                  : data.status === "ACTIVE"
                    ? "bg-indigo-100 text-indigo-800"
                    : "bg-red-100 text-red-800"
                }`}
            >
              {data.status}
            </span>
          </div>
        </div>

        {/* Message Transcript */}
        <div className="mt-4 space-y-3 max-h-[420px] overflow-y-auto pr-1">
          {data.messages.map((m) => {
            const isAgent = m.senderRole === "AGENT";
            return (
              <div
                key={m.id}
                className={`rounded-lg border p-3 text-xs ${isAgent
                    ? "border-indigo-200 bg-indigo-50/50"
                    : "border-emerald-200 bg-emerald-50/50"
                  }`}
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="font-bold text-slate-900">
                    {isAgent ? "BidPilot Agent" : "Freelancer"} · Round {m.roundNumber} ·{" "}
                    <span className="font-mono">{m.action}</span>
                  </span>
                  {m.offerPriceCents !== null && (
                    <span className="rounded bg-white px-2 py-0.5 font-mono font-bold text-slate-900 border border-slate-200">
                      {fmtUsd(m.offerPriceCents)}
                    </span>
                  )}
                </div>
                <p className="mt-1.5 whitespace-pre-wrap text-slate-800">{m.publicMessage}</p>

                {/* Private reasoning is ONLY present & shown for CLIENT / ADMIN */}
                {viewerRole !== "FREELANCER" && m.privateReasoning && (
                  <div className="mt-2 rounded border border-amber-200 bg-amber-50/80 p-2 text-[11px] text-amber-900">
                    <span className="font-bold">Private Agent Reasoning (Client Only):</span>{" "}
                    {m.privateReasoning}
                  </div>
                )}
              </div>
            );
          })}
        </div>

        {/* Freelancer Interactive Turn Controls */}
        {viewerRole === "FREELANCER" && data.status === "ACTIVE" && (
          <div className="mt-4 border-t border-slate-100 pt-4 space-y-3">
            {error && (
              <div className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700">
                {error}
              </div>
            )}

            <div className="grid gap-3 sm:grid-cols-3">
              <div>
                <label className="block text-xs font-medium text-slate-700">
                  Counter Price (USD)
                </label>
                <input
                  type="number"
                  min={1}
                  step={1}
                  value={counterDollars}
                  onChange={(e) => setCounterDollars(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-1.5 text-sm"
                />
              </div>
              <div className="sm:col-span-2">
                <label className="block text-xs font-medium text-slate-700">
                  Message to BidPilot Agent
                </label>
                <input
                  type="text"
                  value={message}
                  onChange={(e) => setMessage(e.target.value)}
                  placeholder="Explain your counteroffer or rationale..."
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-1.5 text-sm"
                />
              </div>
            </div>

            <div className="flex flex-wrap gap-2">
              {lastAgentOffer?.offerPriceCents && (
                <button
                  type="button"
                  disabled={submitting}
                  onClick={() => submitTurn("ACCEPT")}
                  className="rounded-lg bg-emerald-600 px-4 py-2 text-xs font-semibold text-white hover:bg-emerald-700 disabled:opacity-50"
                >
                  {submitting
                    ? "Processing..."
                    : `Accept Agent Offer (${fmtUsd(lastAgentOffer.offerPriceCents)})`}
                </button>
              )}
              <button
                type="button"
                disabled={submitting}
                onClick={() => submitTurn("COUNTER")}
                className="rounded-lg bg-indigo-600 px-4 py-2 text-xs font-semibold text-white hover:bg-indigo-700 disabled:opacity-50"
              >
                {submitting ? "Agent thinking..." : "Send Counteroffer"}
              </button>
              <button
                type="button"
                disabled={submitting}
                onClick={() => submitTurn("REJECT")}
                className="rounded-lg border border-red-200 bg-red-50 px-4 py-2 text-xs font-semibold text-red-700 hover:bg-red-100 disabled:opacity-50"
              >
                Reject & Walk Away
              </button>
            </div>
          </div>
        )}
      </div>

      {/* Client-visible Agent Activity Log */}
      {viewerRole !== "FREELANCER" && data.activityLogs && data.activityLogs.length > 0 && (
        <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-xs">
          <h3 className="text-sm font-semibold text-slate-900">
            Agent Activity Log ({data.activityLogs.length})
          </h3>
          <div className="mt-3 space-y-2">
            {data.activityLogs.map((log) => (
              <div
                key={log.id}
                className="rounded-lg border border-slate-100 bg-slate-50 p-2.5 text-xs"
              >
                <div className="flex items-center justify-between font-semibold text-slate-800">
                  <span>{log.eventType}</span>
                  <span className="text-[11px] font-normal text-slate-500">
                    {new Date(log.createdAt).toLocaleTimeString()}
                  </span>
                </div>
                <div className="mt-0.5 text-slate-700">{log.summary}</div>
                {log.privateReasoning && (
                  <div className="mt-1 text-[11px] text-amber-800">
                    Reasoning: {log.privateReasoning}
                  </div>
                )}
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
