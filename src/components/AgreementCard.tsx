import { formatCents } from "@/modules/escrow/money";

interface Props {
  agreement: {
    version: number;
    agreedPriceCents: number;
    deadline: Date | string;
    revisionLimit: number;
    reviewWindowMinutes: number;
    sha256Hash: string;
    lockedAt: Date | string;
  };
}

export function AgreementCard({ agreement }: Props) {
  return (
    <div className="rounded-xl border border-emerald-200 bg-emerald-50/50 p-5 shadow-xs">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <span className="rounded-full bg-emerald-600 px-2.5 py-0.5 text-[11px] font-bold text-white">
            LOCKED AGREEMENT v{agreement.version}
          </span>
          <span className="text-xs text-emerald-800">
            Locked {new Date(agreement.lockedAt).toLocaleString()}
          </span>
        </div>
        <span className="text-base font-bold text-emerald-900">
          Agreed Price: {formatCents(agreement.agreedPriceCents)}
        </span>
      </div>

      <div className="mt-3 grid gap-2 text-xs text-slate-700 sm:grid-cols-3">
        <div>
          <span className="text-slate-500">Deadline:</span>{" "}
          <strong>{new Date(agreement.deadline).toLocaleString()}</strong>
        </div>
        <div>
          <span className="text-slate-500">Revision Limit:</span>{" "}
          <strong>{agreement.revisionLimit}</strong>
        </div>
        <div>
          <span className="text-slate-500">Review Window:</span>{" "}
          <strong>{agreement.reviewWindowMinutes} min</strong>
        </div>
      </div>

      <div className="mt-3 rounded-lg border border-emerald-200 bg-white p-2.5">
        <div className="text-[10px] font-semibold uppercase tracking-wide text-slate-500">
          Canonical Agreement SHA-256 Hash (Immutable)
        </div>
        <div className="mt-0.5 break-all font-mono text-xs text-slate-800">
          {agreement.sha256Hash}
        </div>
      </div>
    </div>
  );
}
