import { describe, expect, it } from "@effect/vitest";

import { normalizeClaudeTurnTokenUsage } from "../ClaudeTurnTokenUsage.ts";
import { claudeAdvisorUsageFields, recordClaudeAdvisorIterations } from "./claudeAdvisorUsage.ts";

const advisorIteration = (input: number, output: number) => ({
  type: "advisor_message",
  model: "claude-opus-5-5",
  input_tokens: input,
  cache_read_input_tokens: 1_000,
  cache_creation_input_tokens: 0,
  output_tokens: output,
});
const executorIteration = { type: "message", input_tokens: 10, output_tokens: 5 };

describe("claude advisor usage", () => {
  it("counts each message's advisor calls once across repeated content-block frames", () => {
    const turn = new Set<string>();
    recordClaudeAdvisorIterations(turn, "msg-1", { iterations: null });
    recordClaudeAdvisorIterations(turn, "msg-1", {
      iterations: [executorIteration, advisorIteration(200, 50)],
    });
    // A repeated frame for the same message must not double the call.
    recordClaudeAdvisorIterations(turn, "msg-1", {
      iterations: [executorIteration, advisorIteration(200, 50), executorIteration],
    });
    recordClaudeAdvisorIterations(turn, "msg-2", {
      iterations: [advisorIteration(300, 70), { ...advisorIteration(1, 1), model: "<synthetic>" }],
    });

    expect(claudeAdvisorUsageFields(turn)).toEqual({
      advisorUsage: {
        models: ["claude-opus-5-5"],
        calls: 2,
        inputTokens: 500,
        cacheReadTokens: 2_000,
        cacheCreationTokens: 0,
        outputTokens: 120,
      },
    });
    expect(claudeAdvisorUsageFields(new Set())).toEqual({});
  });

  it("rides along on the turn usage keyed by the turn's root model set", () => {
    const rootModels = new Set(["claude-haiku-5-5"]);
    recordClaudeAdvisorIterations(rootModels, "msg-1", { iterations: [advisorIteration(400, 90)] });
    const usage = normalizeClaudeTurnTokenUsage(
      { subtype: "success", usage: { input_tokens: 100, output_tokens: 20 } },
      false,
      "completed",
      [],
      { rootModels },
    );
    expect(usage.advisorUsage?.calls).toBe(1);
    expect(usage.inputTokens).toBe(100);

    const otherTurn = normalizeClaudeTurnTokenUsage(
      { subtype: "success", usage: { input_tokens: 100, output_tokens: 20 } },
      false,
      "completed",
      [],
      { rootModels: new Set(["claude-haiku-5-5"]) },
    );
    expect(otherTurn.advisorUsage).toBeUndefined();
  });
});
