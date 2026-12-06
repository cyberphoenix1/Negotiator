import Link from "next/link";
import { redirect } from "next/navigation";
import { getCurrentSession } from "@/modules/auth/session";
import { getDefaultRouteForRole } from "@/modules/auth/guards";
import { Navbar } from "@/components/Navbar";

export default async function HomePage() {
  const session = await getCurrentSession();
  if (session) {
    redirect(getDefaultRouteForRole(session.role));
  }

  return (
    <div className="min-h-screen bg-slate-50">
      <Navbar user={null} />
      <main className="mx-auto max-w-5xl px-4 py-16 sm:px-6 lg:px-8">
        <div className="rounded-2xl border border-slate-200 bg-white p-8 shadow-sm sm:p-12">
          <div className="inline-flex items-center gap-2 rounded-full border border-indigo-200 bg-indigo-50 px-3 py-1 text-xs font-semibold text-indigo-700">
            Autonomous AI Procurement Agent
          </div>
          <h1 className="mt-4 text-3xl font-bold tracking-tight text-slate-900 sm:text-4xl">
            Delegate hiring, negotiation, deterministic evaluation, and escrow settlement.
          </h1>
          <p className="mt-4 max-w-2xl text-base text-slate-600">
            BidPilot negotiates live with real freelancers using Gemini AI, enforces strict budget
            and fairness guardrails in code, evaluates deliverables deterministically, and settles
            simulated escrow with transparent savings and a 10% commission on savings.
          </p>

          <div className="mt-8 flex flex-wrap gap-4">
            <Link
              href="/login"
              className="rounded-lg bg-indigo-600 px-5 py-2.5 text-sm font-semibold text-white shadow-sm hover:bg-indigo-700"
            >
              Sign in with Demo Accounts
            </Link>
          </div>

          <div className="mt-10 grid gap-6 border-t border-slate-100 pt-8 sm:grid-cols-3">
            <div>
              <h3 className="text-sm font-semibold text-slate-900">1. Client Delegates</h3>
              <p className="mt-1 text-sm text-slate-600">
                Define deliverables, max budget, deterministic checks, and fund simulated escrow.
              </p>
            </div>
            <div>
              <h3 className="text-sm font-semibold text-slate-900">2. Agent Negotiates Live</h3>
              <p className="mt-1 text-sm text-slate-600">
                Gemini weighs 3-axis freelancer reputation & benchmarks without ever leaking budget.
              </p>
            </div>
            <div>
              <h3 className="text-sm font-semibold text-slate-900">3. Deterministic Settlement</h3>
              <p className="mt-1 text-sm text-slate-600">
                SHA-256 locked agreements, automated verification, review window, and ledger split.
              </p>
            </div>
          </div>
        </div>
      </main>
    </div>
  );
}
