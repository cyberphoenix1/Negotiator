import { z } from "zod";

export const CHECK_TYPE_IDS = [
  "FILE_PRESENT",
  "FILE_SIZE",
  "WORD_COUNT",
  "REQUIRED_HEADINGS",
  "REQUIRED_KEYWORDS",
  "REGEX_MATCH",
  "REGEX_NOT_MATCH",
  "JSON_SCHEMA",
  "CSV_SCHEMA",
  "ITEM_COUNT",
  "BEFORE_DEADLINE",
] as const;

export type CheckTypeId = (typeof CHECK_TYPE_IDS)[number];

export const checkConfigSchemas = {
  FILE_PRESENT: z.object({
    filenameOrExt: z.string().min(1, "Provide a filename or extension like .json or report.md"),
  }),
  FILE_SIZE: z.object({
    minBytes: z.number().int().min(0).default(0),
    maxBytes: z.number().int().positive(),
  }),
  WORD_COUNT: z.object({
    minWords: z.number().int().min(0).default(0),
    maxWords: z.number().int().positive(),
  }),
  REQUIRED_HEADINGS: z.object({
    headings: z.array(z.string().min(1)).min(1, "Add at least one required heading"),
  }),
  REQUIRED_KEYWORDS: z.object({
    keywords: z.array(z.string().min(1)).min(1, "Add at least one required keyword"),
    caseSensitive: z.boolean().default(false),
  }),
  REGEX_MATCH: z.object({
    pattern: z.string().min(1),
    flags: z.string().max(6).default("i"),
  }),
  REGEX_NOT_MATCH: z.object({
    pattern: z.string().min(1),
    flags: z.string().max(6).default("i"),
  }),
  JSON_SCHEMA: z.object({
    requiredKeys: z.array(z.string().min(1)).default([]),
    allowArray: z.boolean().default(false),
  }),
  CSV_SCHEMA: z.object({
    requiredColumns: z.array(z.string().min(1)).min(1),
    minRows: z.number().int().min(0).default(1),
    maxRows: z.number().int().positive().default(10000),
  }),
  ITEM_COUNT: z.object({
    minItems: z.number().int().min(1),
    maxItems: z.number().int().positive().default(1000),
  }),
  BEFORE_DEADLINE: z.object({}),
} as const;

export interface CheckTypeMetadata {
  id: CheckTypeId;
  name: string;
  description: string;
  defaultLabel: string;
  defaultConfig: Record<string, unknown>;
}

export const CHECK_TYPE_REGISTRY: Record<CheckTypeId, CheckTypeMetadata> = {
  FILE_PRESENT: {
    id: "FILE_PRESENT",
    name: "File Present (Name / Extension)",
    description: "Requires an uploaded file matching a filename or extension (e.g., .json, report.md).",
    defaultLabel: "Required file attached",
    defaultConfig: { filenameOrExt: ".json" },
  },
  FILE_SIZE: {
    id: "FILE_SIZE",
    name: "File Size Bounds",
    description: "Checks total uploaded file bytes stay within min/max limits.",
    defaultLabel: "File size within bounds",
    defaultConfig: { minBytes: 10, maxBytes: 1048576 },
  },
  WORD_COUNT: {
    id: "WORD_COUNT",
    name: "Word Count Range",
    description: "Checks delivered text word count falls within min and max bounds.",
    defaultLabel: "Minimum & maximum word count",
    defaultConfig: { minWords: 100, maxWords: 2000 },
  },
  REQUIRED_HEADINGS: {
    id: "REQUIRED_HEADINGS",
    name: "Required Headings",
    description: "Checks that specified markdown/section headings appear in the delivery.",
    defaultLabel: "Required document sections",
    defaultConfig: { headings: ["Overview", "Implementation"] },
  },
  REQUIRED_KEYWORDS: {
    id: "REQUIRED_KEYWORDS",
    name: "Required Keywords",
    description: "Verifies all required keywords/terms appear in the delivered text.",
    defaultLabel: "Required terms present",
    defaultConfig: { keywords: ["verification", "summary"], caseSensitive: false },
  },
  REGEX_MATCH: {
    id: "REGEX_MATCH",
    name: "Regex Must Match",
    description: "Verifies delivered text matches a deterministic regular expression.",
    defaultLabel: "Required pattern match",
    defaultConfig: { pattern: "https?://", flags: "i" },
  },
  REGEX_NOT_MATCH: {
    id: "REGEX_NOT_MATCH",
    name: "Regex Must Not Match",
    description: "Fails if forbidden placeholders or patterns (e.g., TODO, FIXME) appear.",
    defaultLabel: "No placeholder markers",
    defaultConfig: { pattern: "\\b(TODO|FIXME|TBD)\\b", flags: "i" },
  },
  JSON_SCHEMA: {
    id: "JSON_SCHEMA",
    name: "Valid JSON & Required Keys",
    description: "Parses JSON from uploaded .json file or text body and verifies required keys.",
    defaultLabel: "Valid JSON structure",
    defaultConfig: { requiredKeys: ["status", "summary"], allowArray: false },
  },
  CSV_SCHEMA: {
    id: "CSV_SCHEMA",
    name: "CSV Columns & Row Count",
    description: "Parses CSV and verifies required header columns and row count bounds.",
    defaultLabel: "Valid CSV schema & row range",
    defaultConfig: { requiredColumns: ["id", "name"], minRows: 1, maxRows: 5000 },
  },
  ITEM_COUNT: {
    id: "ITEM_COUNT",
    name: "Deliverable Item Count",
    description: "Counts JSON array items, numbered/bulleted list items, or non-empty lines.",
    defaultLabel: "Minimum item count",
    defaultConfig: { minItems: 3, maxItems: 500 },
  },
  BEFORE_DEADLINE: {
    id: "BEFORE_DEADLINE",
    name: "Submitted Before Deadline",
    description: "Verifies submission timestamp is on or before the contractual deadline.",
    defaultLabel: "On-time delivery before deadline",
    defaultConfig: {},
  },
};

export function validateCheckConfig(checkType: CheckTypeId, config: unknown) {
  const schema = checkConfigSchemas[checkType];
  return schema.safeParse(config);
}
