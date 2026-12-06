import { describe, it, expect } from "vitest";
import {
  buildCanonicalAgreementJson,
  computeAgreementHash,
  verifyAgreementHash,
  type CanonicalAgreementInput,
} from "@/modules/agreement/lock";

function makeAgreementInput(overrides: Partial<CanonicalAgreementInput> = {}): CanonicalAgreementInput {
  return {
    version: 1,
    taskId: "task_1",
    proposalId: "prop_1",
    clientId: "client_1",
    freelancerId: "free_1",
    agreedPriceCents: 75_000,
    deadlineIso: "2026-12-20T00:00:00.000Z",
    revisionLimit: 2,
    reviewWindowMinutes: 5,
    deliverables: ["Architecture Doc", "Audit JSON"],
    acceptanceChecks: [
      {
        id: "chk_2",
        orderIndex: 1,
        checkType: "BEFORE_DEADLINE",
        label: "On time",
        description: "Before deadline",
        configJson: {},
        required: true,
      },
      {
        id: "chk_1",
        orderIndex: 0,
        checkType: "WORD_COUNT",
        label: "Word count",
        description: "Min 100 words",
        configJson: { maxWords: 1000, minWords: 100 },
        required: true,
      },
    ],
    ...overrides,
  };
}

describe("Canonical Agreement Locking & SHA-256 Hash", () => {
  it("produces deterministic canonical JSON and identical SHA-256 regardless of check/key order", () => {
    const a = makeAgreementInput();
    const b = makeAgreementInput({
      acceptanceChecks: [
        {
          id: "chk_1",
          orderIndex: 0,
          checkType: "WORD_COUNT",
          label: "Word count",
          description: "Min 100 words",
          configJson: { minWords: 100, maxWords: 1000 }, // reversed keys
          required: true,
        },
        {
          id: "chk_2",
          orderIndex: 1,
          checkType: "BEFORE_DEADLINE",
          label: "On time",
          description: "Before deadline",
          configJson: {},
          required: true,
        },
      ],
    });

    const jsonA = buildCanonicalAgreementJson(a);
    const jsonB = buildCanonicalAgreementJson(b);
    expect(jsonA).toBe(jsonB);

    const hashA = computeAgreementHash(jsonA);
    const hashB = computeAgreementHash(jsonB);
    expect(hashA).toHaveLength(64);
    expect(hashA).toBe(hashB);
    expect(verifyAgreementHash(jsonA, hashA)).toBe(true);
  });

  it("detects any tampering with agreed price or requirements", () => {
    const original = buildCanonicalAgreementJson(makeAgreementInput());
    const originalHash = computeAgreementHash(original);

    const tampered = buildCanonicalAgreementJson(
      makeAgreementInput({ agreedPriceCents: 75_001 })
    );
    expect(computeAgreementHash(tampered)).not.toBe(originalHash);
    expect(verifyAgreementHash(tampered, originalHash)).toBe(false);
  });
});
