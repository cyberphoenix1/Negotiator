import { z } from "zod";
import { TaskCategory, TaskComplexity } from "@prisma/client";
import { CHECK_TYPE_IDS, validateCheckConfig, type CheckTypeId } from "@/modules/evaluator/check-types";

export const acceptanceCheckInputSchema = z
  .object({
    checkType: z.enum(CHECK_TYPE_IDS),
    label: z.string().min(2).max(140),
    description: z.string().min(2).max(500),
    configJson: z.record(z.unknown()),
    required: z.boolean().default(true),
  })
  .superRefine((val, ctx) => {
    const res = validateCheckConfig(val.checkType as CheckTypeId, val.configJson);
    if (!res.success) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: `Invalid config for ${val.checkType}: ${res.error.issues
          .map((i) => `${i.path.join(".")}: ${i.message}`)
          .join("; ")}`,
        path: ["configJson"],
      });
    }
  });

export const createTaskSchema = z.object({
  title: z.string().min(4).max(160),
  description: z.string().min(10).max(4000),
  category: z.nativeEnum(TaskCategory),
  complexity: z.nativeEnum(TaskComplexity),
  deliverables: z.array(z.string().min(2).max(300)).min(1).max(20),
  maxBudgetCents: z.number().int().positive().max(100_000_000),
  deadline: z.string().datetime(),
  revisionLimit: z.number().int().min(0).max(10).default(2),
  reviewWindowMinutes: z.number().int().min(1).max(10080).default(5),
  commissionAcknowledged: z.boolean().default(false),
  acceptanceChecks: z.array(acceptanceCheckInputSchema).min(1).max(25),
  privateEvalConfig: z.object({
    internalNotes: z.string().max(2000).default(""),
    weights: z
      .object({
        quality: z.number().min(0).max(1),
        reliability: z.number().min(0).max(1),
        price: z.number().min(0).max(1),
      })
      .default({ quality: 0.45, reliability: 0.35, price: 0.2 }),
    priorityBias: z.enum(["BALANCED", "QUALITY_FIRST", "COST_SENSITIVE"]).default("BALANCED"),
  }),
  fundAndPublish: z.boolean().default(false),
});

export const fundTaskSchema = z.object({
  commissionAcknowledged: z.literal(true, {
    errorMap: () => ({
      message: "You must explicitly acknowledge the 10% savings commission before funding.",
    }),
  }),
  publishImmediately: z.boolean().default(true),
});
