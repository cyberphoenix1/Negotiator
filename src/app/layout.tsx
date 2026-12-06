import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "BidPilot — Autonomous AI Procurement Agent",
  description:
    "Autonomous AI procurement agent with live negotiation, deterministic acceptance checks, reputation intelligence, and simulated escrow.",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en">
      <body className="min-h-screen bg-slate-50 text-slate-900 antialiased">
        {children}
      </body>
    </html>
  );
}
