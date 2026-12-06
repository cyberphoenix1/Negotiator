import type { ReputationScore } from "@prisma/client";

interface Props {
  scores: ReputationScore[];
  compact?: boolean;
}

export function FreelancerScoreCard({ scores, compact = false }: Props) {
  if (scores.length === 0) {
    return (
      <div className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-xs text-slate-600">
        <span className="font-semibold text-slate-800">UNVERIFIED</span> · No verified history yet (not low-scoring).
      </div>
    );
  }

  return (
    <div className={compact ? "space-y-2" : "grid gap-3 sm:grid-cols-2"}>
      {scores.map((s) => {
        const isUnverified = s.confidence === "UNVERIFIED" || s.sampleCount === 0;
        return (
          <div
            key={s.id}
            className="rounded-lg border border-slate-200 bg-slate-50/80 p-3 text-xs"
          >
            <div className="flex items-center justify-between gap-2">
              <span className="font-bold text-slate-900">{s.category}</span>
              <span
                className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${
                  s.confidence === "HIGH"
                    ? "bg-emerald-100 text-emerald-800"
                    : s.confidence === "MEDIUM"
                    ? "bg-indigo-100 text-indigo-800"
                    : s.confidence === "LOW"
                    ? "bg-amber-100 text-amber-800"
                    : "bg-slate-200 text-slate-700"
                }`}
              >
                {s.confidence} ({s.sampleCount} verified)
              </span>
            </div>

            {isUnverified ? (
              <p className="mt-2 text-slate-600">
                New / Unverified in {s.category}. No completed verified transactions yet (not penalized).
              </p>
            ) : (
              <div className="mt-2.5 grid grid-cols-3 gap-2 text-center">
                <div className="rounded bg-white p-1.5 border border-slate-200">
                  <div className="text-[10px] text-slate-500">Quality</div>
                  <div className="text-sm font-bold text-slate-900">{Math.round(s.qualityScore)}</div>
                </div>
                <div className="rounded bg-white p-1.5 border border-slate-200">
                  <div className="text-[10px] text-slate-500">Reliability</div>
                  <div className="text-sm font-bold text-slate-900">{Math.round(s.reliabilityScore)}</div>
                </div>
                <div className="rounded bg-white p-1.5 border border-slate-200">
                  <div className="text-[10px] text-slate-500">Price Comp.</div>
                  <div className="text-sm font-bold text-slate-900">
                    {Math.round(s.priceCompetitivenessScore)}
                  </div>
                </div>
              </div>
            )}
          </div>
        );
      })}
    </div>
  );
}
