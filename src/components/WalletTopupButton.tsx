"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";

export function WalletTopupButton() {
  const router = useRouter();
  const [loading, setLoading] = useState(false);

  async function handleTopup() {
    setLoading(true);
    try {
      const res = await fetch("/api/wallet/topup", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ amountCents: 500_000 }), // +$5,000 simulated
      });
      if (res.ok) {
        router.refresh();
      }
    } finally {
      setLoading(false);
    }
  }

  return (
    <button
      type="button"
      onClick={handleTopup}
      disabled={loading}
      className="mt-1 rounded border border-indigo-200 bg-indigo-50 px-2 py-0.5 text-[11px] font-semibold text-indigo-700 hover:bg-indigo-100 disabled:opacity-50"
    >
      {loading ? "Adding..." : "+ $5,000 Simulated Top-Up"}
    </button>
  );
}
