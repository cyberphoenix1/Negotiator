import { NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { getEscrowProvider } from "@/modules/escrow";

export async function GET() {
  try {
    await prisma.$queryRaw`SELECT 1`;
    const escrow = getEscrowProvider();
    return NextResponse.json({
      status: "ok",
      db: "connected",
      simulatedEscrow: escrow.isSimulated,
      escrowProvider: escrow.providerName,
    });
  } catch (error) {
    console.error("[GET /api/health]", error);
    return NextResponse.json({ status: "error", db: "disconnected" }, { status: 500 });
  }
}
