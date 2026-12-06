import { NextResponse } from "next/server";
import { z } from "zod";
import { UserRole, TaskCategory } from "@prisma/client";
import { prisma } from "@/lib/db";
import { hashPassword } from "@/modules/auth/password";
import { setSessionCookie } from "@/modules/auth/session";
import { getDefaultRouteForRole } from "@/modules/auth/guards";

const registerSchema = z.object({
  email: z.string().email(),
  name: z.string().min(2).max(80),
  password: z.string().min(6).max(128),
  role: z.enum(["CLIENT", "FREELANCER"]),
  headline: z.string().max(120).optional(),
  bio: z.string().max(1000).optional(),
  categories: z.array(z.nativeEnum(TaskCategory)).optional(),
});

export async function POST(req: Request) {
  try {
    const body = await req.json();
    const parsed = registerSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: "Validation failed", details: parsed.error.flatten() },
        { status: 400 }
      );
    }

    const email = parsed.data.email.trim().toLowerCase();
    const existing = await prisma.user.findUnique({ where: { email } });
    if (existing) {
      return NextResponse.json({ error: "Email is already registered" }, { status: 409 });
    }

    const role = parsed.data.role as UserRole;
    const passwordHash = hashPassword(parsed.data.password);

    const user = await prisma.$transaction(async (tx) => {
      const created = await tx.user.create({
        data: {
          email,
          name: parsed.data.name.trim(),
          passwordHash,
          role,
        },
      });

      if (role === "CLIENT") {
        // Give new simulated client accounts a starting simulated wallet balance ($10,000)
        await tx.ledgerAccount.create({
          data: {
            ownerId: created.id,
            accountType: "CLIENT_WALLET",
            label: `${created.name} Simulated Wallet`,
            balanceCents: 1_000_000,
            isSimulated: true,
          },
        });
      } else if (role === "FREELANCER") {
        const categories =
          parsed.data.categories && parsed.data.categories.length > 0
            ? parsed.data.categories
            : [TaskCategory.SOFTWARE];

        const profile = await tx.freelancerProfile.create({
          data: {
            userId: created.id,
            headline: parsed.data.headline?.trim() || "Independent Specialist",
            bio: parsed.data.bio?.trim() || "New freelancer on BidPilot.",
            categories,
            completedCount: 0,
          },
        });

        // Initialize UNVERIFIED reputation rows (NOT low-scoring)
        await tx.reputationScore.createMany({
          data: categories.map((category) => ({
            freelancerProfileId: profile.id,
            category,
            qualityScore: 0,
            reliabilityScore: 0,
            priceCompetitivenessScore: 0,
            confidence: "UNVERIFIED",
            sampleCount: 0,
          })),
        });

        await tx.ledgerAccount.create({
          data: {
            ownerId: created.id,
            accountType: "FREELANCER_WALLET",
            label: `${created.name} Simulated Earnings`,
            balanceCents: 0,
            isSimulated: true,
          },
        });
      }

      return created;
    });

    await setSessionCookie({
      id: user.id,
      email: user.email,
      name: user.name,
      role: user.role,
    });

    return NextResponse.json(
      {
        user: {
          id: user.id,
          email: user.email,
          name: user.name,
          role: user.role,
        },
        redirectTo: getDefaultRouteForRole(user.role),
      },
      { status: 201 }
    );
  } catch (error) {
    console.error("[POST /api/auth/register]", error);
    return NextResponse.json({ error: "Registration failed" }, { status: 500 });
  }
}
