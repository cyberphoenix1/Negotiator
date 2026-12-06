"use client";

import {
  CHECK_TYPE_IDS,
  CHECK_TYPE_REGISTRY,
  type CheckTypeId,
} from "@/modules/evaluator/check-types";

export interface DraftAcceptanceCheck {
  id: string;
  checkType: CheckTypeId;
  label: string;
  description: string;
  configJson: Record<string, unknown>;
  required: boolean;
}

interface Props {
  checks: DraftAcceptanceCheck[];
  onChange: (checks: DraftAcceptanceCheck[]) => void;
}

export function AcceptanceCheckBuilder({ checks, onChange }: Props) {
  function addCheck(typeId: CheckTypeId) {
    const meta = CHECK_TYPE_REGISTRY[typeId];
    onChange([
      ...checks,
      {
        id: `chk_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
        checkType: typeId,
        label: meta.defaultLabel,
        description: meta.description,
        configJson: structuredClone(meta.defaultConfig),
        required: true,
      },
    ]);
  }

  function updateCheck(id: string, patch: Partial<DraftAcceptanceCheck>) {
    onChange(checks.map((c) => (c.id === id ? { ...c, ...patch } : c)));
  }

  function updateConfig(id: string, key: string, value: unknown) {
    onChange(
      checks.map((c) =>
        c.id === id ? { ...c, configJson: { ...c.configJson, [key]: value } } : c
      )
    );
  }

  function removeCheck(id: string) {
    onChange(checks.filter((c) => c.id !== id));
  }

  return (
    <div className="space-y-4">
      <div className="rounded-lg border border-indigo-100 bg-indigo-50/50 p-4">
        <div className="text-xs font-semibold uppercase tracking-wide text-indigo-800">
          Add Deterministic Check (Visible to Freelancers in Contract)
        </div>
        <div className="mt-2 flex flex-wrap gap-2">
          {CHECK_TYPE_IDS.map((typeId) => (
            <button
              key={typeId}
              type="button"
              onClick={() => addCheck(typeId)}
              className="rounded-md border border-indigo-200 bg-white px-2.5 py-1.5 text-xs font-medium text-indigo-700 shadow-xs hover:bg-indigo-50"
            >
              + {CHECK_TYPE_REGISTRY[typeId].name}
            </button>
          ))}
        </div>
      </div>

      {checks.length === 0 && (
        <div className="rounded-lg border border-dashed border-slate-300 p-6 text-center text-sm text-slate-500">
          Add at least one deterministic acceptance check above.
        </div>
      )}

      <div className="space-y-3">
        {checks.map((chk, idx) => {
          const meta = CHECK_TYPE_REGISTRY[chk.checkType];
          return (
            <div key={chk.id} className="rounded-xl border border-slate-200 bg-white p-4 shadow-xs">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <span className="rounded bg-slate-100 px-2 py-0.5 font-mono text-xs font-semibold text-slate-700">
                    #{idx + 1} · {chk.checkType}
                  </span>
                  <span className="text-xs text-slate-500">{meta.name}</span>
                </div>
                <div className="flex items-center gap-3">
                  <label className="flex items-center gap-1.5 text-xs text-slate-700">
                    <input
                      type="checkbox"
                      checked={chk.required}
                      onChange={(e) => updateCheck(chk.id, { required: e.target.checked })}
                    />
                    Required
                  </label>
                  <button
                    type="button"
                    onClick={() => removeCheck(chk.id)}
                    className="text-xs font-medium text-red-600 hover:text-red-700"
                  >
                    Remove
                  </button>
                </div>
              </div>

              <div className="mt-3 grid gap-3 sm:grid-cols-2">
                <div>
                  <label className="block text-xs font-medium text-slate-600">Check Label</label>
                  <input
                    type="text"
                    value={chk.label}
                    onChange={(e) => updateCheck(chk.id, { label: e.target.value })}
                    className="mt-1 w-full rounded-md border border-slate-300 px-2.5 py-1.5 text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-600">
                    Contractual Explanation
                  </label>
                  <input
                    type="text"
                    value={chk.description}
                    onChange={(e) => updateCheck(chk.id, { description: e.target.value })}
                    className="mt-1 w-full rounded-md border border-slate-300 px-2.5 py-1.5 text-sm"
                  />
                </div>
              </div>

              {/* Type-specific deterministic parameters */}
              <div className="mt-3 grid gap-3 rounded-lg bg-slate-50 p-3 sm:grid-cols-2">
                {chk.checkType === "FILE_PRESENT" && (
                  <div className="sm:col-span-2">
                    <label className="block text-xs font-medium text-slate-600">
                      Filename or Extension (e.g. .json, report.md)
                    </label>
                    <input
                      type="text"
                      value={String(chk.configJson.filenameOrExt ?? "")}
                      onChange={(e) => updateConfig(chk.id, "filenameOrExt", e.target.value)}
                      className="mt-1 w-full rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-sm"
                    />
                  </div>
                )}

                {chk.checkType === "FILE_SIZE" && (
                  <>
                    <div>
                      <label className="block text-xs font-medium text-slate-600">Min Bytes</label>
                      <input
                        type="number"
                        min={0}
                        value={Number(chk.configJson.minBytes ?? 0)}
                        onChange={(e) =>
                          updateConfig(chk.id, "minBytes", Math.max(0, Number(e.target.value) || 0))
                        }
                        className="mt-1 w-full rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-sm"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-slate-600">Max Bytes</label>
                      <input
                        type="number"
                        min={1}
                        value={Number(chk.configJson.maxBytes ?? 1048576)}
                        onChange={(e) =>
                          updateConfig(chk.id, "maxBytes", Math.max(1, Number(e.target.value) || 1))
                        }
                        className="mt-1 w-full rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-sm"
                      />
                    </div>
                  </>
                )}

                {chk.checkType === "WORD_COUNT" && (
                  <>
                    <div>
                      <label className="block text-xs font-medium text-slate-600">Min Words</label>
                      <input
                        type="number"
                        min={0}
                        value={Number(chk.configJson.minWords ?? 0)}
                        onChange={(e) =>
                          updateConfig(chk.id, "minWords", Math.max(0, Number(e.target.value) || 0))
                        }
                        className="mt-1 w-full rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-sm"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-slate-600">Max Words</label>
                      <input
                        type="number"
                        min={1}
                        value={Number(chk.configJson.maxWords ?? 2000)}
                        onChange={(e) =>
                          updateConfig(chk.id, "maxWords", Math.max(1, Number(e.target.value) || 1))
                        }
                        className="mt-1 w-full rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-sm"
                      />
                    </div>
                  </>
                )}

                {chk.checkType === "REQUIRED_HEADINGS" && (
                  <div className="sm:col-span-2">
                    <label className="block text-xs font-medium text-slate-600">
                      Required Headings (comma-separated)
                    </label>
                    <input
                      type="text"
                      value={
                        Array.isArray(chk.configJson.headings)
                          ? (chk.configJson.headings as string[]).join(", ")
                          : ""
                      }
                      onChange={(e) =>
                        updateConfig(
                          chk.id,
                          "headings",
                          e.target.value
                            .split(",")
                            .map((s) => s.trim())
                            .filter(Boolean)
                        )
                      }
                      className="mt-1 w-full rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-sm"
                    />
                  </div>
                )}

                {chk.checkType === "REQUIRED_KEYWORDS" && (
                  <>
                    <div>
                      <label className="block text-xs font-medium text-slate-600">
                        Required Keywords (comma-separated)
                      </label>
                      <input
                        type="text"
                        value={
                          Array.isArray(chk.configJson.keywords)
                            ? (chk.configJson.keywords as string[]).join(", ")
                            : ""
                        }
                        onChange={(e) =>
                          updateConfig(
                            chk.id,
                            "keywords",
                            e.target.value
                              .split(",")
                              .map((s) => s.trim())
                              .filter(Boolean)
                          )
                        }
                        className="mt-1 w-full rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-sm"
                      />
                    </div>
                    <div className="flex items-end pb-1">
                      <label className="flex items-center gap-2 text-xs text-slate-700">
                        <input
                          type="checkbox"
                          checked={Boolean(chk.configJson.caseSensitive)}
                          onChange={(e) =>
                            updateConfig(chk.id, "caseSensitive", e.target.checked)
                          }
                        />
                        Case-sensitive match
                      </label>
                    </div>
                  </>
                )}

                {(chk.checkType === "REGEX_MATCH" || chk.checkType === "REGEX_NOT_MATCH") && (
                  <>
                    <div>
                      <label className="block text-xs font-medium text-slate-600">
                        Regex Pattern
                      </label>
                      <input
                        type="text"
                        value={String(chk.configJson.pattern ?? "")}
                        onChange={(e) => updateConfig(chk.id, "pattern", e.target.value)}
                        className="mt-1 w-full rounded-md border border-slate-300 bg-white px-2.5 py-1.5 font-mono text-sm"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-slate-600">Flags</label>
                      <input
                        type="text"
                        value={String(chk.configJson.flags ?? "i")}
                        onChange={(e) => updateConfig(chk.id, "flags", e.target.value)}
                        className="mt-1 w-full rounded-md border border-slate-300 bg-white px-2.5 py-1.5 font-mono text-sm"
                      />
                    </div>
                  </>
                )}

                {chk.checkType === "JSON_SCHEMA" && (
                  <>
                    <div>
                      <label className="block text-xs font-medium text-slate-600">
                        Required Top-Level Keys (comma-separated)
                      </label>
                      <input
                        type="text"
                        value={
                          Array.isArray(chk.configJson.requiredKeys)
                            ? (chk.configJson.requiredKeys as string[]).join(", ")
                            : ""
                        }
                        onChange={(e) =>
                          updateConfig(
                            chk.id,
                            "requiredKeys",
                            e.target.value
                              .split(",")
                              .map((s) => s.trim())
                              .filter(Boolean)
                          )
                        }
                        className="mt-1 w-full rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-sm"
                      />
                    </div>
                    <div className="flex items-end pb-1">
                      <label className="flex items-center gap-2 text-xs text-slate-700">
                        <input
                          type="checkbox"
                          checked={Boolean(chk.configJson.allowArray)}
                          onChange={(e) => updateConfig(chk.id, "allowArray", e.target.checked)}
                        />
                        Allow JSON array root
                      </label>
                    </div>
                  </>
                )}

                {chk.checkType === "CSV_SCHEMA" && (
                  <>
                    <div className="sm:col-span-2">
                      <label className="block text-xs font-medium text-slate-600">
                        Required Columns (comma-separated)
                      </label>
                      <input
                        type="text"
                        value={
                          Array.isArray(chk.configJson.requiredColumns)
                            ? (chk.configJson.requiredColumns as string[]).join(", ")
                            : ""
                        }
                        onChange={(e) =>
                          updateConfig(
                            chk.id,
                            "requiredColumns",
                            e.target.value
                              .split(",")
                              .map((s) => s.trim())
                              .filter(Boolean)
                          )
                        }
                        className="mt-1 w-full rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-sm"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-slate-600">Min Rows</label>
                      <input
                        type="number"
                        min={0}
                        value={Number(chk.configJson.minRows ?? 1)}
                        onChange={(e) =>
                          updateConfig(chk.id, "minRows", Math.max(0, Number(e.target.value) || 0))
                        }
                        className="mt-1 w-full rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-sm"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-slate-600">Max Rows</label>
                      <input
                        type="number"
                        min={1}
                        value={Number(chk.configJson.maxRows ?? 5000)}
                        onChange={(e) =>
                          updateConfig(chk.id, "maxRows", Math.max(1, Number(e.target.value) || 1))
                        }
                        className="mt-1 w-full rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-sm"
                      />
                    </div>
                  </>
                )}

                {chk.checkType === "ITEM_COUNT" && (
                  <>
                    <div>
                      <label className="block text-xs font-medium text-slate-600">Min Items</label>
                      <input
                        type="number"
                        min={1}
                        value={Number(chk.configJson.minItems ?? 1)}
                        onChange={(e) =>
                          updateConfig(chk.id, "minItems", Math.max(1, Number(e.target.value) || 1))
                        }
                        className="mt-1 w-full rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-sm"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-slate-600">Max Items</label>
                      <input
                        type="number"
                        min={1}
                        value={Number(chk.configJson.maxItems ?? 500)}
                        onChange={(e) =>
                          updateConfig(chk.id, "maxItems", Math.max(1, Number(e.target.value) || 1))
                        }
                        className="mt-1 w-full rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-sm"
                      />
                    </div>
                  </>
                )}

                {chk.checkType === "BEFORE_DEADLINE" && (
                  <div className="sm:col-span-2 text-xs text-slate-600">
                    Automatically verifies that the delivery `submittedAt` timestamp is ≤ the locked agreement deadline.
                  </div>
                )}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
