import { NextResponse } from "next/server";
import { redirect } from "next/navigation";
import type { UserRole } from "@prisma/client";
import { prisma } from "@/lib/db";
import { getCurrentSession, type SessionPayload } from "./session";

export class AuthError extends Error {
  status: number;
  constructor(message: string, status = 401) {
    super(message);
    this.status = status;
  }
}

/**
 * API helper: validates current session and verifies the user still exists in DB.
 */
export async function requireApiSession(allowedRoles?: UserRole[]): Promise<SessionPayload> {
  const session = await getCurrentSession();
  if (!session) {
    throw new AuthError("Authentication required", 401);
  }
  const user = await prisma.user.findUnique({
    where: { id: session.userId },
    select: { id: true, role: true, email: true, name: true },
  });
  if (!user) {
    throw new AuthError("User session no longer valid", 401);
  }
  if (allowedRoles && !allowedRoles.includes(user.role)) {
    throw new AuthError("Forbidden for your role", 403);
  }
  return {
    ...session,
    role: user.role,
    email: user.email,
    name: user.name,
  };
}

/**
 * Server Component helper: redirects to /login if unauthenticated or unauthorized.
 */
export async function requirePageSession(allowedRoles?: UserRole[]): Promise<SessionPayload> {
  const session = await getCurrentSession();
  if (!session) {
    redirect("/login");
  }
  const user = await prisma.user.findUnique({
    where: { id: session.userId },
    select: { id: true, role: true, email: true, name: true },
  });
  if (!user) {
    redirect("/login");
  }
  if (allowedRoles && !allowedRoles.includes(user.role)) {
    redirect(getDefaultRouteForRole(user.role));
  }
  return {
    ...session,
    role: user.role,
    email: user.email,
    name: user.name,
  };
}

export function getDefaultRouteForRole(role: UserRole): string {
  switch (role) {
    case "CLIENT":
      return "/client";
    case "FREELANCER":
      return "/freelancer";
    case "ADMIN":
      return "/admin";
  }
}

export function handleApiError(error: unknown): NextResponse {
  if (error instanceof AuthError) {
    return NextResponse.json({ error: error.message }, { status: error.status });
  }
  console.error("[API Error]", error);
  return NextResponse.json({ error: "Internal server error" }, { status: 500 });
}
