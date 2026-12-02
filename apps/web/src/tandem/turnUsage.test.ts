import { describe, expect, it } from "vite-plus/test";
import type { ProviderThreadId, ProviderTurnId } from "@t3tools/contracts";

import {
  PREFIX_BLOAT_THRESHOLD_TOKENS,
  formatCacheTtl,
  formatTurnUsageDetail,
  formatTurnUsageLabel,
  indexTurnUsageByProviderTurnId,
  messageIdsShowingTurnUsage,
  tandemTurnUsageFromProviderTurn,
  turnCacheHitRatio,
  turnUsageBreakdown,
} from "./turnUsage";

describe("tandemTurnUsageFromProviderTurn", () => {
  it("sums input and output and keeps the breakdown", () => {
    expect(
      tandemTurnUsageFromProviderTurn({
        usedTokens: 12000,
        inputTokens: 800,
        cachedInputTokens: 400,
        outputTokens: 200,
        reasoningOutputTokens: 50,
        updatedAt: "2026-10-07T00:00:00.000Z",
      }),
    ).toEqual({
      totalTokens: 1000,
      inputTokens: 800,
      cachedInputTokens: 400,
      outputTokens: 200,
      reasoningOutputTokens: 50,
    });
  });

  it("maps TurnTokenUsage reasoningTokens into reasoningOutputTokens", () => {
    expect(
      tandemTurnUsageFromProviderTurn({
        usageScope: "main_agent",
        usageStatus: "complete",
        hasSubagents: false,
        inputTokens: 800,
        cachedInputTokens: 400,
        outputTokens: 200,
        reasoningTokens: 75,
      }),
    ).toEqual({
      totalTokens: 1000,
      inputTokens: 800,
      cachedInputTokens: 400,
      outputTokens: 200,
      reasoningOutputTokens: 75,
    });
  });

  it("hides a context-window report that has no turn breakdown", () => {
    expect(
      tandemTurnUsageFromProviderTurn({
        usedTokens: 12000,
        maxTokens: 200000,
        updatedAt: "2026-10-07T00:00:00.000Z",
      }),
    ).toBeNull();
  });
});

describe("indexTurnUsageByProviderTurnId", () => {
  it("prefers turnTokenUsage over legacy tokenUsage and falls back to tokenUsage", () => {
    const turn1 = "turn-1" as ProviderTurnId;
    const turn2 = "turn-2" as ProviderTurnId;
    const indexed = indexTurnUsageByProviderTurnId([
      {
        id: turn1,
        turnTokenUsage: {
          usageScope: "main_agent",
          usageStatus: "complete",
          hasSubagents: false,
          inputTokens: 40,
          outputTokens: 60,
          reasoningTokens: 10,
        },
        tokenUsage: {
          usedTokens: 10,
          inputTokens: 4,
          outputTokens: 6,
          updatedAt: "2026-10-07T00:00:00.000Z",
        },
      },
      {
        id: turn2,
        tokenUsage: {
          usedTokens: 10,
          inputTokens: 4,
          outputTokens: 6,
          updatedAt: "2026-10-07T00:00:00.000Z",
        },
      },
      {
        id: "turn-3" as ProviderTurnId,
        tokenUsage: { usedTokens: 10, updatedAt: "2026-10-07T00:00:00.000Z" },
      },
    ]);
    expect(indexed.get(turn1)).toEqual({
      totalTokens: 100,
      inputTokens: 40,
      outputTokens: 60,
      reasoningOutputTokens: 10,
    });
    expect(indexed.get(turn2)?.totalTokens).toBe(10);
    expect(indexed.size).toBe(2);
  });
});

describe("messageIdsShowingTurnUsage", () => {
  it("keeps only the last assistant message of each provider turn", () => {
    const ids = messageIdsShowingTurnUsage([
      {
        kind: "message",
        message: { id: "first" },
        projectedItem: { item: { type: "assistant_message", providerTurnId: "turn-1" } },
      },
      {
        kind: "assistant-meta",
        message: { id: "first" },
        projectedItem: { item: { type: "assistant_message", providerTurnId: "turn-1" } },
      },
      {
        kind: "message",
        message: { id: "second" },
        projectedItem: { item: { type: "assistant_message", providerTurnId: "turn-1" } },
      },
      {
        kind: "message",
        message: { id: "other" },
        projectedItem: { item: { type: "assistant_message", providerTurnId: "turn-2" } },
      },
    ]);
    expect([...ids].sort()).toEqual(["other", "second"]);
  });
});

describe("formatTurnUsageLabel", () => {
  it("names the turn total and the parts", () => {
    const usage = {
      totalTokens: 1500,
      inputTokens: 1000,
      outputTokens: 500,
    };
    expect(formatTurnUsageLabel(usage)).toContain("tokens");
    expect(formatTurnUsageDetail(usage)).toContain("Input: 1,000");
    expect(formatTurnUsageDetail(usage)).toContain("Output: 500");
  });
});

describe("true cost and prefix breakdown", () => {
  const sessionA = "session-a" as ProviderThreadId;
  const sessionB = "session-b" as ProviderThreadId;
  const sample = (inputTokens: number, extra: { promptCacheTtlMs?: number } = {}) => ({
    usedTokens: inputTokens + 100,
    inputTokens,
    outputTokens: 100,
    updatedAt: "2026-12-03T00:00:00.000Z",
    ...extra,
  });

  it("measures each session's prefix on its first turn and flags a bloated one", () => {
    const indexed = indexTurnUsageByProviderTurnId([
      {
        id: "a-2" as ProviderTurnId,
        providerThreadId: sessionA,
        ordinal: 2,
        tokenUsage: sample(90_000, { promptCacheTtlMs: 3_600_000 }),
      },
      {
        id: "a-1" as ProviderTurnId,
        providerThreadId: sessionA,
        ordinal: 1,
        tokenUsage: sample(62_000),
      },
      {
        id: "b-1" as ProviderTurnId,
        providerThreadId: sessionB,
        ordinal: 1,
        tokenUsage: sample(18_000),
      },
    ]);

    expect(indexed.get("a-1" as ProviderTurnId)?.prefix).toEqual({
      tokens: 62_000,
      bloated: true,
      measuredHere: true,
    });
    expect(indexed.get("a-2" as ProviderTurnId)?.prefix).toEqual({
      tokens: 62_000,
      bloated: true,
      measuredHere: false,
    });
    expect(indexed.get("a-2" as ProviderTurnId)?.promptCacheTtlMs).toBe(3_600_000);
    expect(indexed.get("b-1" as ProviderTurnId)?.prefix?.bloated).toBe(false);
  });

  it("puts the bloat threshold at 50k tokens inclusive", () => {
    const prefixAt = (tokens: number) =>
      indexTurnUsageByProviderTurnId([
        {
          id: "t" as ProviderTurnId,
          providerThreadId: sessionA,
          ordinal: 1,
          tokenUsage: sample(tokens),
        },
      ]).get("t" as ProviderTurnId)?.prefix?.bloated;
    expect(PREFIX_BLOAT_THRESHOLD_TOKENS).toBe(50_000);
    expect(prefixAt(49_999)).toBe(false);
    expect(prefixAt(50_000)).toBe(true);
  });

  it("warns about a large prefix in the breakdown and the accessible label", () => {
    const usage = indexTurnUsageByProviderTurnId([
      {
        id: "t" as ProviderTurnId,
        providerThreadId: sessionA,
        ordinal: 1,
        tokenUsage: sample(75_000),
      },
    ]).get("t" as ProviderTurnId)!;
    const prefix = turnUsageBreakdown(usage).find((section) => section.title === "Turn-1 prefix");
    expect(prefix?.rows[0]).toEqual({
      label: "Prefix (large)",
      value: "75,000 tokens",
      tone: "warning",
    });
    expect(prefix?.note).toContain("MCP");
    expect(formatTurnUsageDetail(usage)).toContain("Large turn-1 prefix: 75,000");
  });

  it("shows advisor calls, models, and tokens apart from the main agent and other usage", () => {
    const usage = tandemTurnUsageFromProviderTurn({
      usageScope: "main_agent",
      usageStatus: "complete",
      hasSubagents: true,
      inputTokens: 40_000,
      cachedInputTokens: 30_000,
      cacheCreationTokens: 5_000,
      outputTokens: 2_000,
      otherUsage: { inputTokens: 9_000, outputTokens: 700 },
      advisorUsage: {
        models: ["claude-opus-5-5"],
        calls: 2,
        inputTokens: 1_000,
        cacheReadTokens: 6_000,
        cacheCreationTokens: 500,
        outputTokens: 800,
      },
    })!;
    const sections = turnUsageBreakdown(usage);
    const advisor = sections.find((section) => section.title.startsWith("Advisor"));
    expect(advisor?.title).toBe("Advisor · 2 calls");
    expect(advisor?.rows).toEqual([
      { label: "Model", value: "claude-opus-5-5" },
      { label: "Input", value: "7,500" },
      { label: "Output", value: "800" },
    ]);
    expect(sections.find((section) => section.title === "Other provider usage")?.rows).toEqual([
      { label: "Input", value: "9,000" },
      { label: "Output", value: "700" },
    ]);
    // The main agent total stays the executor's own; advisor and other usage are not folded in.
    expect(sections[0]?.title).toBe("Main agent · 42,000 tokens");
    expect(formatTurnUsageDetail(usage)).toContain("Advisor calls: 2");
  });

  it("omits advisor and prefix sections when neither was reported", () => {
    const sections = turnUsageBreakdown({ totalTokens: 100, inputTokens: 80, outputTokens: 20 });
    expect(sections.map((section) => section.title)).toEqual(["Main agent · 100 tokens"]);
  });

  it("reports cache hit ratio and TTL", () => {
    expect(turnCacheHitRatio({ totalTokens: 1, inputTokens: 200, cachedInputTokens: 150 })).toBe(
      0.75,
    );
    expect(turnCacheHitRatio({ totalTokens: 1, inputTokens: 200 })).toBeNull();
    expect(formatCacheTtl(300_000)).toBe("5m");
    expect(formatCacheTtl(3_600_000)).toBe("1h");
  });
});
