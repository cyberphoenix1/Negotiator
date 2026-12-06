import { NextResponse } from "next/server";
import { z } from "zod";
import { handleApiError, requireApiSession } from "@/modules/auth/guards";
import { getEscrowProvider } from "@/modules/escrow";
import { formatCents } from "@/modules/escrow/money";

const topupSchema = z.object({
  amountCents: z.number().int().positive().max(2_500_000),
});

export async function POST(req: Request) {
  try {
    const session = await requireApiSession(["CLIENT"]);
    const body = await req.json();
    const parsed = topupSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json({ error: "Invalid top-up amount" }, { status: 400 });
    }

    const escrow = getEscrowProvider();
    const wallet = await escrow.topUpClientWallet({
      userId: session.userId,
      label: `${session.name} Wallet`,
      amountCents: parsed.data.amountCents,
      description: `Wallet top-up (${formatCents(parsed.data.amountCents)})`,
    });

    return NextResponse.json({ wallet, isSimulated: escrow.isSimulated });
  } catch (error) {
    return handleApiError(error);
  }
}
