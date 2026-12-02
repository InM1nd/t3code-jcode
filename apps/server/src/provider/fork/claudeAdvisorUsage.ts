import type { TurnAdvisorUsage } from "@t3tools/contracts";

interface AdvisorIteration {
  readonly model: string;
  readonly inputTokens: number;
  readonly cacheReadTokens: number;
  readonly cacheCreationTokens: number;
  readonly outputTokens: number;
}

// Keyed by the turn's `rootModels` set: the one per-turn object that both the adapter's message
// loop and `normalizeClaudeTurnTokenUsage` already hold, so neither needs a new parameter.
const advisorIterationsByTurn = new WeakMap<object, Map<string, readonly AdvisorIteration[]>>();

function tokens(value: unknown): number {
  return typeof value === "number" && Number.isFinite(value) && value >= 0 ? Math.round(value) : 0;
}

function advisorIterationsFromUsage(usage: unknown): readonly AdvisorIteration[] {
  if (typeof usage !== "object" || usage === null) return [];
  const iterations = (usage as Record<string, unknown>)["iterations"];
  if (!Array.isArray(iterations)) return [];
  const advisors: AdvisorIteration[] = [];
  for (const iteration of iterations) {
    if (typeof iteration !== "object" || iteration === null) continue;
    const fields = iteration as Record<string, unknown>;
    if (fields["type"] !== "advisor_message") continue;
    const model = typeof fields["model"] === "string" ? fields["model"].trim() : "";
    if (model.length === 0 || model === "<synthetic>") continue;
    advisors.push({
      model,
      inputTokens: tokens(fields["input_tokens"]),
      cacheReadTokens: tokens(fields["cache_read_input_tokens"]),
      cacheCreationTokens: tokens(fields["cache_creation_input_tokens"]),
      outputTokens: tokens(fields["output_tokens"]),
    });
  }
  return advisors;
}

/**
 * Claude repeats a message's usage on each content-block frame, sometimes before the advisor ran,
 * so a message keeps its most complete advisor list instead of summing frames.
 */
export function recordClaudeAdvisorIterations(
  turn: object,
  messageId: string | undefined,
  usage: unknown,
): void {
  if (!messageId) return;
  const advisors = advisorIterationsFromUsage(usage);
  if (advisors.length === 0) return;
  let byMessage = advisorIterationsByTurn.get(turn);
  if (byMessage === undefined) {
    byMessage = new Map();
    advisorIterationsByTurn.set(turn, byMessage);
  }
  const held = byMessage.get(messageId);
  if (held === undefined || advisors.length >= held.length) byMessage.set(messageId, advisors);
}

export function claudeAdvisorUsageFields(turn: object | undefined): {
  advisorUsage?: TurnAdvisorUsage;
} {
  const byMessage = turn === undefined ? undefined : advisorIterationsByTurn.get(turn);
  if (byMessage === undefined || byMessage.size === 0) return {};
  const models = new Set<string>();
  let calls = 0;
  let inputTokens = 0;
  let cacheReadTokens = 0;
  let cacheCreationTokens = 0;
  let outputTokens = 0;
  for (const advisors of byMessage.values()) {
    for (const advisor of advisors) {
      models.add(advisor.model);
      calls += 1;
      inputTokens += advisor.inputTokens;
      cacheReadTokens += advisor.cacheReadTokens;
      cacheCreationTokens += advisor.cacheCreationTokens;
      outputTokens += advisor.outputTokens;
    }
  }
  return {
    advisorUsage: {
      models: [...models],
      calls,
      inputTokens,
      cacheReadTokens,
      cacheCreationTokens,
      outputTokens,
    },
  };
}
