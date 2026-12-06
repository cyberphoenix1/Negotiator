import { describe, it, expect } from "vitest";
import { hashPassword, verifyPassword } from "@/modules/auth/password";
import { createSessionToken, verifySessionToken } from "@/modules/auth/session";

describe("Auth utilities", () => {
  it("hashes and verifies passwords with per-user salt", () => {
    const h1 = hashPassword("password123");
    const h2 = hashPassword("password123");
    expect(h1).not.toBe(h2);
    expect(verifyPassword("password123", h1)).toBe(true);
    expect(verifyPassword("wrong-password", h1)).toBe(false);
  });

  it("signs and verifies session tokens", () => {
    const token = createSessionToken({
      id: "user_1",
      email: "client@bidpilot.demo",
      name: "Elena",
      role: "CLIENT",
    });
    const parsed = verifySessionToken(token);
    expect(parsed).not.toBeNull();
    expect(parsed?.userId).toBe("user_1");
    expect(parsed?.role).toBe("CLIENT");

    const tampered = `${token}x`;
    expect(verifySessionToken(tampered)).toBeNull();
  });
});
