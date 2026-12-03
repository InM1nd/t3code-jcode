import { describe, expect, it } from "@effect/vitest";

import { parseClaudeLine } from "../provider/Drivers/claudeUsage.ts";
import { parseRateTable, priceUsage } from "./usagePricing.ts";

// Haiku-shaped rates with a 100K long-context tier. The tier omits a 1-hour write rate, so it keeps
// the base 1h/input ratio (2x) applied to the tier's input rate.
const table = parseRateTable({
  "claude-haiku-5-5": {
    input_cost_per_token: 1e-6,
    output_cost_per_token: 5e-6,
    cache_read_input_token_cost: 1e-7,
    cache_creation_input_token_cost: 1.25e-6,
    cache_creation_input_token_cost_above_1hr: 2e-6,
    input_cost_per_token_above_100k_tokens: 2e-6,
    output_cost_per_token_above_100k_tokens: 7.5e-6,
    cache_read_input_token_cost_above_100k_tokens: 2e-7,
    cache_creation_input_token_cost_above_100k_tokens: 2.5e-6,
  },
  "claude-opus-5-5": {
    input_cost_per_token: 5e-6,
    output_cost_per_token: 2.5e-5,
    cache_read_input_token_cost: 5e-7,
    cache_creation_input_token_cost: 6.25e-6,
  },
});

interface RequestUsage {
  readonly input: number;
  readonly cacheRead: number;
  readonly cacheWrite: number;
  readonly output: number;
  readonly cacheWrite1h?: number;
  readonly iterations?: readonly unknown[];
}

let requestSeq = 0;
function transcriptLine(model: string, usage: RequestUsage): string {
  requestSeq += 1;
  return JSON.stringify({
    type: "assistant",
    timestamp: "2026-12-03T00:00:00.000Z",
    requestId: `req-${requestSeq}`,
    sessionId: "session",
    message: {
      id: `msg-${requestSeq}`,
      model,
      usage: {
        input_tokens: usage.input,
        cache_read_input_tokens: usage.cacheRead,
        cache_creation_input_tokens: usage.cacheWrite,
        output_tokens: usage.output,
        ...(usage.cacheWrite1h === undefined
          ? {}
          : { cache_creation: { ephemeral_1h_input_tokens: usage.cacheWrite1h } }),
        ...(usage.iterations === undefined ? {} : { iterations: usage.iterations }),
      },
    },
  });
}

const priceLine = (model: string, usage: RequestUsage) =>
  parseClaudeLine(transcriptLine(model, usage)).map((record) => priceUsage(table, record).costUsd);

const base = (u: RequestUsage) =>
  u.input * 1e-6 + u.cacheRead * 1e-7 + u.cacheWrite * 1.25e-6 + u.output * 5e-6;
const tier = (u: RequestUsage) =>
  u.input * 2e-6 + u.cacheRead * 2e-7 + u.cacheWrite * 2.5e-6 + u.output * 7.5e-6;

describe("Haiku long-context tier (fork regression)", () => {
  it("selects the tier per request, not from the turn's summed prompt", () => {
    // Two requests of one turn: 60K stays at base rates, 150K bills every token at the tier.
    const small = { input: 2_000, cacheRead: 55_000, cacheWrite: 3_000, output: 500 };
    const large = { input: 5_000, cacheRead: 140_000, cacheWrite: 5_000, output: 900 };
    const records = [
      ...parseClaudeLine(transcriptLine("claude-haiku-5-5", small)),
      ...parseClaudeLine(transcriptLine("claude-haiku-5-5", large)),
    ];

    // Claude transcripts record one usage per API request, so no call-count averaging applies.
    expect(records.map((record) => record.modelCalls)).toEqual([undefined, undefined]);
    const perRequest = records.map((record) => priceUsage(table, record).costUsd);
    expect(perRequest[0]).toBeCloseTo(base(small), 12);
    expect(perRequest[1]).toBeCloseTo(tier(large), 12);

    // Pricing the summed turn (210K) would wrongly lift the 60K request into the tier.
    const summed = tier({
      input: small.input + large.input,
      cacheRead: small.cacheRead + large.cacheRead,
      cacheWrite: small.cacheWrite + large.cacheWrite,
      output: small.output + large.output,
    });
    expect(perRequest[0]! + perRequest[1]!).toBeLessThan(summed);
  });

  it("counts input, cache reads, and cache writes toward the strict 100K threshold", () => {
    const at = { input: 10_000, cacheRead: 80_000, cacheWrite: 10_000, output: 1_000 };
    const above = { ...at, cacheWrite: 10_001 };
    expect(priceLine("claude-haiku-5-5", at)[0]).toBeCloseTo(base(at), 12);
    expect(priceLine("claude-haiku-5-5", above)[0]).toBeCloseTo(tier(above), 12);
  });

  it("bills 1-hour cache writes at the tier's scaled 1h rate", () => {
    const usage = {
      input: 1_000,
      cacheRead: 100_000,
      cacheWrite: 20_000,
      cacheWrite1h: 8_000,
      output: 0,
    };
    expect(priceLine("claude-haiku-5-5", usage)[0]).toBeCloseTo(
      1_000 * 2e-6 + 100_000 * 2e-7 + 12_000 * 2.5e-6 + 8_000 * 4e-6,
      12,
    );
  });

  it("prices advisor iterations at the advisor model's rates, outside the executor's tier", () => {
    const executor = { input: 5_000, cacheRead: 120_000, cacheWrite: 0, output: 400 };
    const costs = priceLine("claude-haiku-5-5", {
      ...executor,
      iterations: [
        {
          type: "message",
          input_tokens: 5_000,
          cache_read_input_tokens: 120_000,
          output_tokens: 400,
        },
        {
          type: "advisor_message",
          model: "claude-opus-5-5",
          input_tokens: 3_000,
          cache_read_input_tokens: 110_000,
          cache_creation_input_tokens: 0,
          output_tokens: 600,
        },
      ],
    });
    expect(costs).toHaveLength(2);
    expect(costs[0]).toBeCloseTo(tier(executor), 12);
    expect(costs[1]).toBeCloseTo(3_000 * 5e-6 + 110_000 * 5e-7 + 600 * 2.5e-5, 12);
  });
});
