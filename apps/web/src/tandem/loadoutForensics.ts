import type { CostForensicsReport, LoadoutCheckReport } from "@t3tools/contracts";

/** `http` servers are not probed locally, so they count as healthy. */
const HEALTHY_MCP = new Set(["ok", "http"]);

export function summarizeLoadout(report: LoadoutCheckReport) {
  const brokenMcp = report.mcpHealth
    .filter((server) => !HEALTHY_MCP.has(server.status))
    .map((server) => server.name);
  return {
    tone: report.status === "ok" ? "ok" : report.status === "error" ? "error" : "warning",
    probed: report.items.some((item) => item.source === "probed"),
    topItems: report.items
      .filter((item) => item.status !== "disabled" && item.alwaysOnTokens > 0)
      .toSorted((a, b) => b.alwaysOnTokens - a.alwaysOnTokens)
      .slice(0, 3),
    mcpTotal: report.mcpHealth.length,
    brokenMcp,
    needsPlan: report.status === "drift" || report.status === "over_budget",
  } as const;
}

export function topCostCauses(report: CostForensicsReport, limit = 3) {
  return report.causes.toSorted((a, b) => b.costUsd - a.costUsd).slice(0, limit);
}

export function advisorSharePct(summary: CostForensicsReport["summary"]): number {
  return summary.totalCostUsd > 0 ? (summary.advisorCostUsd / summary.totalCostUsd) * 100 : 0;
}

export const formatUsd = (value: number) => `$${value.toFixed(2)}`;
