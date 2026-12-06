import { describe, it, expect } from "vitest";
import {
  serializeNegotiationMessageForFreelancer,
  serializeTaskForFreelancer,
} from "@/modules/auth/serializers";
import { createTaskSchema } from "@/lib/validation/task";

describe("Freelancer DTO isolation & task validation", () => {
  it("strips maxBudgetCents, privateEvalConfig, and privateReasoning from freelancer views", () => {
    const rawTask = {
      id: "task_1",
      clientId: "client_1",
      title: "Secure API Audit",
      description: "Audit endpoints and produce report",
      category: "SOFTWARE" as const,
      complexity: "MEDIUM" as const,
      deliverablesJson: ["Report"],
      maxBudgetCents: 150_000,
      commissionBps: 1000,
      commissionAcknowledged: true,
      commissionAckAt: new Date(),
      deadline: new Date(Date.now() + 86_400_000),
      revisionLimit: 2,
      reviewWindowMinutes: 5,
      isHistorical: false,
      createdAt: new Date(),
      updatedAt: new Date(),
      privateEvalConfig: { internalNotes: "SECRET BUDGET NOTE" },
      acceptanceChecks: [
        {
          id: "chk_1",
          taskId: "task_1",
          orderIndex: 0,
          checkType: "WORD_COUNT",
          label: "Word count",
          description: "Min 100 words",
          configJson: { minWords: 100, maxWords: 1000 },
          required: true,
        },
      ],
      transaction: {
        id: "txn_1",
        state: "PUBLISHED" as const,
        agreedAmountCents: null,
        revisionsUsed: 0,
        reviewDeadlineAt: null,
      },
      client: { id: "client_1", name: "Elena" },
    };

    const serialized = serializeTaskForFreelancer(rawTask);
    const json = JSON.stringify(serialized);
    expect(json).not.toContain("maxBudgetCents");
    expect(json).not.toContain("150000");
    expect(json).not.toContain("privateEvalConfig");
    expect(json).not.toContain("SECRET BUDGET NOTE");
    expect(serialized.acceptanceChecks).toHaveLength(1);

    const rawMsg = {
      id: "msg_1",
      negotiationId: "neg_1",
      roundNumber: 1,
      senderRole: "AGENT" as const,
      action: "OFFER" as const,
      offerPriceCents: 75_000,
      publicMessage: "We offer $750 based on project scope.",
      privateReasoning: "Client max budget is $1,500; starting at 50%.",
      createdAt: new Date(),
    };

    const safeMsg = serializeNegotiationMessageForFreelancer(rawMsg);
    const msgJson = JSON.stringify(safeMsg);
    expect(msgJson).not.toContain("privateReasoning");
    expect(msgJson).not.toContain("Client max budget is $1,500");
    expect(safeMsg.publicMessage).toBe("We offer $750 based on project scope.");
  });

  it("validates deterministic acceptance check configs via createTaskSchema", () => {
    const valid = createTaskSchema.safeParse({
      title: "JSON API Spec",
      description: "Create a valid JSON API schema specification document.",
      category: "SOFTWARE",
      complexity: "LOW",
      deliverables: ["JSON spec"],
      maxBudgetCents: 50_000,
      deadline: new Date(Date.now() + 86_400_000).toISOString(),
      revisionLimit: 2,
      reviewWindowMinutes: 5,
      commissionAcknowledged: true,
      acceptanceChecks: [
        {
          checkType: "JSON_SCHEMA",
          label: "Valid JSON",
          description: "Must parse cleanly",
          configJson: { requiredKeys: ["version"], allowArray: false },
          required: true,
        },
      ],
      privateEvalConfig: {
        internalNotes: "Test",
        weights: { quality: 0.5, reliability: 0.3, price: 0.2 },
        priorityBias: "BALANCED",
      },
      fundAndPublish: false,
    });
    expect(valid.success).toBe(true);

    const invalidCheck = createTaskSchema.safeParse({
      title: "Bad Check Config",
      description: "Missing requiredColumns for CSV_SCHEMA",
      category: "DATA",
      complexity: "LOW",
      deliverables: ["CSV"],
      maxBudgetCents: 50_000,
      deadline: new Date(Date.now() + 86_400_000).toISOString(),
      acceptanceChecks: [
        {
          checkType: "CSV_SCHEMA",
          label: "Bad CSV",
          description: "No columns",
          configJson: { requiredColumns: [] },
          required: true,
        },
      ],
      privateEvalConfig: {
        internalNotes: "",
        weights: { quality: 0.4, reliability: 0.3, price: 0.3 },
        priorityBias: "BALANCED",
      },
    });
    expect(invalidCheck.success).toBe(false);
  });
});
