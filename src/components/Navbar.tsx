"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";

interface NavbarProps {
  user: {
    id: string;
    name: string;
    email: string;
    role: "CLIENT" | "FREELANCER" | "ADMIN";
  } | null;
  isSimulatedEscrow?: boolean;
}

export function Navbar({ user, isSimulatedEscrow = false }: NavbarProps) {
  const router = useRouter();
  const [loggingOut, setLoggingOut] = useState(false);

  async function handleLogout() {
    setLoggingOut(true);
    try {
      await fetch("/api/auth/logout", { method: "POST" });
      router.push("/login");
      router.refresh();
    } finally {
      setLoggingOut(false);
    }
  }

  const roleBadgeColors = {
    CLIENT: "bg-indigo-100 text-indigo-800 border-indigo-200",
    FREELANCER: "bg-emerald-100 text-emerald-800 border-emerald-200",
    ADMIN: "bg-amber-100 text-amber-800 border-amber-200",
  };

  return (
    <header className="sticky top-0 z-30 border-b border-slate-200 bg-white/95 backdrop-blur">
      <div className="mx-auto flex max-w-7xl items-center justify-between px-4 py-3 sm:px-6 lg:px-8">
        <div className="flex items-center gap-4">
          <Link href="/" className="flex items-center gap-2 font-bold tracking-tight text-slate-900">
            <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-indigo-600 text-sm font-bold text-white">
              BP
            </span>
            <span className="text-lg">BidPilot</span>
          </Link>
          {isSimulatedEscrow ? (
            <span className="hidden rounded-full border border-amber-300 bg-amber-50 px-2.5 py-0.5 text-xs font-medium text-amber-800 sm:inline-block">
              Simulated Escrow (No Real Funds)
            </span>
          ) : (
            <span className="hidden rounded-full border border-emerald-300 bg-emerald-50 px-2.5 py-0.5 text-xs font-medium text-emerald-800 sm:inline-block">
              Tachi / Bitcoin Signet · MockUSD Test Token
            </span>
          )}
        </div>

        <nav className="flex items-center gap-4 text-sm">
          {user ? (
            <>
              {user.role === "CLIENT" && (
                <>
                  <Link href="/client" className="font-medium text-slate-700 hover:text-indigo-600">
                    Client Dashboard
                  </Link>
                  <Link
                    href="/freelancers"
                    className="font-medium text-slate-600 hover:text-indigo-600"
                  >
                    Talent Directory
                  </Link>
                </>
              )}
              {user.role === "FREELANCER" && (
                <>
                  <Link
                    href="/freelancer"
                    className="font-medium text-slate-700 hover:text-indigo-600"
                  >
                    Job Board & Workspace
                  </Link>
                  <Link
                    href="/freelancer/reputation"
                    className="font-medium text-slate-600 hover:text-indigo-600"
                  >
                    My Reputation
                  </Link>
                </>
              )}
              {user.role === "ADMIN" && (
                <Link href="/admin" className="font-medium text-slate-700 hover:text-indigo-600">
                  Arbitration Console
                </Link>
              )}

              <div className="flex items-center gap-2 border-l border-slate-200 pl-4">
                <span className="hidden text-xs text-slate-500 md:inline">{user.name}</span>
                <span
                  className={`rounded-full border px-2 py-0.5 text-xs font-semibold ${
                    roleBadgeColors[user.role]
                  }`}
                >
                  {user.role}
                </span>
                <button
                  onClick={handleLogout}
                  disabled={loggingOut}
                  className="rounded-md border border-slate-300 bg-white px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50"
                >
                  {loggingOut ? "..." : "Sign out"}
                </button>
              </div>
            </>
          ) : (
            <Link
              href="/login"
              className="rounded-md bg-indigo-600 px-3.5 py-1.5 text-sm font-medium text-white hover:bg-indigo-700"
            >
              Sign in
            </Link>
          )}
        </nav>
      </div>
    </header>
  );
}
