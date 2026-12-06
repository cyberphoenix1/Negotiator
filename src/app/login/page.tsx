"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Navbar } from "@/components/Navbar";

const DEMO_ACCOUNTS = [
  {
    email: "client@bidpilot.demo",
    password: "password123",
    role: "CLIENT",
    label: "Elena Vance (Apex Procurement)",
    note: "Primary Client · $15,000 simulated wallet · 2 active tasks",
  },
  {
    email: "client2@bidpilot.demo",
    password: "password123",
    role: "CLIENT",
    label: "Marcus Chen (Northstar Labs)",
    note: "Secondary Client · $10,000 simulated wallet",
  },
  {
    email: "maya@bidpilot.demo",
    password: "password123",
    role: "FREELANCER",
    label: "Maya Lin",
    note: "Expensive-but-excellent · Software & Data · High Confidence",
  },
  {
    email: "nina@bidpilot.demo",
    password: "password123",
    role: "FREELANCER",
    label: "Nina Kowalski",
    note: "Balanced Full-Stack Software · Medium Confidence",
  },
  {
    email: "devon@bidpilot.demo",
    password: "password123",
    role: "FREELANCER",
    label: "Devon Brooks",
    note: "Cheap-but-unreliable · Software & Writing · Low Reliability",
  },
  {
    email: "aria@bidpilot.demo",
    password: "password123",
    role: "FREELANCER",
    label: "Aria Patel",
    note: "New / Unverified Freelancer · Design & Writing · 0 history",
  },
  {
    email: "liam@bidpilot.demo",
    password: "password123",
    role: "FREELANCER",
    label: "Liam O'Connor",
    note: "Senior Technical Writer · High Confidence",
  },
  {
    email: "sofia@bidpilot.demo",
    password: "password123",
    role: "FREELANCER",
    label: "Sofia Alvarez",
    note: "Data Engineer · Strong Value · Medium Confidence",
  },
  {
    email: "kenji@bidpilot.demo",
    password: "password123",
    role: "FREELANCER",
    label: "Kenji Takahashi",
    note: "Design Systems Lead · Medium Confidence",
  },
  {
    email: "admin@bidpilot.demo",
    password: "password123",
    role: "ADMIN",
    label: "BidPilot Arbitrator",
    note: "Admin · Dispute queue & freelancer database",
  },
] as const;

export default function LoginPage() {
  const router = useRouter();
  const [mode, setMode] = useState<"login" | "register">("login");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [name, setName] = useState("");
  const [role, setRole] = useState<"CLIENT" | "FREELANCER">("CLIENT");
  const [headline, setHeadline] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setLoading(true);
    try {
      const endpoint = mode === "login" ? "/api/auth/login" : "/api/auth/register";
      const payload =
        mode === "login"
          ? { email, password }
          : { email, password, name, role, headline: headline || undefined };

      const res = await fetch(endpoint, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error || "Authentication failed");
        return;
      }
      router.push(data.redirectTo || "/");
      router.refresh();
    } catch {
      setError("Network error while signing in");
    } finally {
      setLoading(false);
    }
  }

  async function quickLogin(demoEmail: string, demoPassword: string) {
    setError(null);
    setLoading(true);
    try {
      const res = await fetch("/api/auth/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email: demoEmail, password: demoPassword }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error || "Quick login failed");
        return;
      }
      router.push(data.redirectTo || "/");
      router.refresh();
    } catch {
      setError("Network error during quick login");
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="min-h-screen bg-slate-50">
      <Navbar user={null} />
      <main className="mx-auto max-w-6xl px-4 py-10 sm:px-6 lg:px-8">
        <div className="grid gap-8 lg:grid-cols-12">
          {/* Auth Form */}
          <div className="lg:col-span-5">
            <div className="rounded-xl border border-slate-200 bg-white p-6 shadow-sm">
              <div className="mb-6 flex rounded-lg bg-slate-100 p-1">
                <button
                  type="button"
                  onClick={() => {
                    setMode("login");
                    setError(null);
                  }}
                  className={`flex-1 rounded-md py-1.5 text-sm font-medium ${
                    mode === "login"
                      ? "bg-white text-slate-900 shadow-sm"
                      : "text-slate-600 hover:text-slate-900"
                  }`}
                >
                  Sign In
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setMode("register");
                    setError(null);
                  }}
                  className={`flex-1 rounded-md py-1.5 text-sm font-medium ${
                    mode === "register"
                      ? "bg-white text-slate-900 shadow-sm"
                      : "text-slate-600 hover:text-slate-900"
                  }`}
                >
                  Create Account
                </button>
              </div>

              {error && (
                <div className="mb-4 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700">
                  {error}
                </div>
              )}

              <form onSubmit={handleSubmit} className="space-y-4">
                {mode === "register" && (
                  <>
                    <div>
                      <label className="block text-sm font-medium text-slate-700">Full Name</label>
                      <input
                        type="text"
                        required
                        value={name}
                        onChange={(e) => setName(e.target.value)}
                        placeholder="Jane Doe"
                        className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-indigo-500 focus:outline-none"
                      />
                    </div>
                    <div>
                      <label className="block text-sm font-medium text-slate-700">Role</label>
                      <select
                        value={role}
                        onChange={(e) => setRole(e.target.value as "CLIENT" | "FREELANCER")}
                        className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-indigo-500 focus:outline-none"
                      >
                        <option value="CLIENT">CLIENT (Delegate tasks & simulated escrow)</option>
                        <option value="FREELANCER">FREELANCER (Propose, negotiate & deliver)</option>
                      </select>
                    </div>
                    {role === "FREELANCER" && (
                      <div>
                        <label className="block text-sm font-medium text-slate-700">
                          Headline (optional)
                        </label>
                        <input
                          type="text"
                          value={headline}
                          onChange={(e) => setHeadline(e.target.value)}
                          placeholder="e.g. Senior Backend Engineer"
                          className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-indigo-500 focus:outline-none"
                        />
                      </div>
                    )}
                  </>
                )}

                <div>
                  <label className="block text-sm font-medium text-slate-700">Email</label>
                  <input
                    type="email"
                    required
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="client@bidpilot.demo"
                    className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-indigo-500 focus:outline-none"
                  />
                </div>

                <div>
                  <label className="block text-sm font-medium text-slate-700">Password</label>
                  <input
                    type="password"
                    required
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="••••••••"
                    className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-indigo-500 focus:outline-none"
                  />
                </div>

                <button
                  type="submit"
                  disabled={loading}
                  className="w-full rounded-lg bg-indigo-600 px-4 py-2.5 text-sm font-semibold text-white hover:bg-indigo-700 disabled:opacity-50"
                >
                  {loading
                    ? "Signing in..."
                    : mode === "login"
                    ? "Sign In"
                    : "Create Account"}
                </button>
              </form>
            </div>
          </div>

          {/* Seeded Demo Accounts */}
          <div className="lg:col-span-7">
            <div className="rounded-xl border border-slate-200 bg-white p-6 shadow-sm">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h2 className="text-base font-semibold text-slate-900">
                    Seeded Demo Accounts
                  </h2>
                  <p className="text-xs text-slate-500">
                    Open a second browser/incognito window to run Client and Freelancer live side by side.
                    Password for all seeded accounts:{" "}
                    <code className="rounded bg-slate-100 px-1.5 py-0.5 font-mono text-slate-800">
                      password123
                    </code>
                  </p>
                </div>
              </div>

              <div className="mt-4 grid gap-2.5 sm:grid-cols-2">
                {DEMO_ACCOUNTS.map((acct) => (
                  <button
                    key={acct.email}
                    type="button"
                    disabled={loading}
                    onClick={() => quickLogin(acct.email, acct.password)}
                    className="flex flex-col items-start rounded-lg border border-slate-200 p-3 text-left transition hover:border-indigo-400 hover:bg-indigo-50/40 disabled:opacity-50"
                  >
                    <div className="flex w-full items-center justify-between gap-2">
                      <span className="text-sm font-semibold text-slate-900">{acct.label}</span>
                      <span
                        className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${
                          acct.role === "CLIENT"
                            ? "bg-indigo-100 text-indigo-800"
                            : acct.role === "FREELANCER"
                            ? "bg-emerald-100 text-emerald-800"
                            : "bg-amber-100 text-amber-800"
                        }`}
                      >
                        {acct.role}
                      </span>
                    </div>
                    <span className="mt-0.5 font-mono text-xs text-slate-600">{acct.email}</span>
                    <span className="mt-1 text-xs text-slate-500">{acct.note}</span>
                  </button>
                ))}
              </div>
            </div>
          </div>
        </div>
      </main>
    </div>
  );
}
