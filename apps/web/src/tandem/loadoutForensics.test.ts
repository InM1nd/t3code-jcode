import { describe, expect, it } from "vite-plus/test";
import type { CostForensicsReport, LoadoutCheckReport } from "@t3tools/contracts";

import { advisorSharePct, formatUsd, summarizeLoadout, topCostCauses } from "./loadoutForensics";

const item = (name: string, alwaysOnTokens: number, status = "ok", source = "static") => ({
  provider: "claude",
  kind: "plugin",
  name,
  alwaysOnTokens,
  source,
  confidence: "low",
  status,
  detail: "",
});

const report = (overrides: Partial<LoadoutCheckReport> = {}): LoadoutCheckReport => ({
  schemaVersion: 1,
  host: null,
  project: null,
  budgetTokens: null,
  warnTokens: null,
  estimatedAlwaysOnTokens: 2901,
  status: "ok",
  fingerprint: "f",
  items: [item("a", 10), item("b", 900), item("c", 0), item("d", 5000, "disabled"), item("e", 50)],
  drifts: [],
  mcpHealth: [
    { name: "one", status: "ok", detail: "" },
    { name: "two", status: "http", detail: "" },
    { name: "three", status: "missing_binary", detail: "" },
  ],
  secretErrors: [],
  warnings: [],
  ...overrides,
});

describe("summarizeLoadout", () => {
  it("ranks active items and flags broken MCP servers", () => {
    const summary = summarizeLoadout(report());
    expect(summary.topItems.map((entry) => entry.name)).toEqual(["b", "e", "a"]);
    expect(summary.mcpTotal).toBe(3);
    expect(summary.brokenMcp).toEqual(["three"]);
    expect(summary.tone).toBe("ok");
    expect(summary.needsPlan).toBe(false);
    expect(summary.probed).toBe(false);
  });

  it("suggests a plan for drift and over budget", () => {
    expect(summarizeLoadout(report({ status: "drift" })).needsPlan).toBe(true);
    expect(summarizeLoadout(report({ status: "over_budget" }))).toMatchObject({
      needsPlan: true,
      tone: "warning",
    });
    expect(summarizeLoadout(report({ status: "error" })).tone).toBe("error");
  });

  it("notices probed measurements", () => {
    expect(summarizeLoadout(report({ items: [item("x", 1, "ok", "probed")] })).probed).toBe(true);
  });
});

describe("cost digest helpers", () => {
  const cause = (kind: string, costUsd: number) => ({
    kind,
    title: kind,
    costUsd,
    shareOfTotalPct: 1,
    occurrences: 1,
  });

  it("computes the advisor share", () => {
    const summary = { totalCostUsd: 20, advisorCostUsd: 5 } as CostForensicsReport["summary"];
    expect(advisorSharePct(summary)).toBe(25);
    expect(advisorSharePct({ ...summary, totalCostUsd: 0 })).toBe(0);
  });

  it("keeps the three costliest causes", () => {
    const causes = topCostCauses({
      causes: [cause("a", 1), cause("b", 4), cause("c", 3), cause("d", 2)],
    } as unknown as CostForensicsReport);
    expect(causes.map((entry) => entry.kind)).toEqual(["b", "c", "d"]);
  });

  it("formats dollars", () => {
    expect(formatUsd(184.711422)).toBe("$184.71");
  });
});
