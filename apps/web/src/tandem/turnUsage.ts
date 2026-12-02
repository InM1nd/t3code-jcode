import type {
  OrchestrationV2ProviderTurn,
  OrchestrationV2ProviderTurnTokenUsage,
  ProviderTurnId,
  TurnAdvisorUsage,
  TurnTokenUsage,
} from "@t3tools/contracts";

import { formatContextWindowTokens } from "../lib/contextWindow";

/** A first-turn prompt this large usually means config, MCP tool, or skill bloat. */
export const PREFIX_BLOAT_THRESHOLD_TOKENS = 50_000;

export type TandemTurnPrefix = {
  readonly tokens: number;
  readonly bloated: boolean;
  /** This turn is the session's first, so the prefix was measured here. */
  readonly measuredHere: boolean;
};

export type TandemTurnUsage = {
  readonly totalTokens: number;
  readonly inputTokens?: number;
  readonly cachedInputTokens?: number;
  readonly cacheCreationTokens?: number;
  readonly outputTokens?: number;
  readonly reasoningOutputTokens?: number;
  readonly otherUsage?: { readonly inputTokens: number; readonly outputTokens: number };
  readonly advisor?: TurnAdvisorUsage;
  readonly promptCacheTtlMs?: number;
  readonly prefix?: TandemTurnPrefix;
};

/** A label only when the provider reported this turn's input or output. */
export function tandemTurnUsageFromProviderTurn(
  usage: TurnTokenUsage | OrchestrationV2ProviderTurnTokenUsage | undefined,
): TandemTurnUsage | null {
  if (!usage) return null;
  const inputTokens = usage.inputTokens;
  const outputTokens = usage.outputTokens;
  const total = (inputTokens ?? 0) + (outputTokens ?? 0);
  if (total <= 0) return null;
  const reasoningOutputTokens =
    "reasoningTokens" in usage
      ? usage.reasoningTokens
      : "reasoningOutputTokens" in usage
        ? usage.reasoningOutputTokens
        : undefined;
  const turnFields = "usageScope" in usage ? usage : undefined;
  return {
    totalTokens: total,
    ...(inputTokens !== undefined ? { inputTokens } : {}),
    ...(usage.cachedInputTokens !== undefined
      ? { cachedInputTokens: usage.cachedInputTokens }
      : {}),
    ...(turnFields?.cacheCreationTokens !== undefined
      ? { cacheCreationTokens: turnFields.cacheCreationTokens }
      : {}),
    ...(outputTokens !== undefined ? { outputTokens } : {}),
    ...(reasoningOutputTokens !== undefined ? { reasoningOutputTokens } : {}),
    ...(turnFields?.otherUsage !== undefined ? { otherUsage: turnFields.otherUsage } : {}),
    ...(turnFields?.advisorUsage !== undefined ? { advisor: turnFields.advisorUsage } : {}),
  };
}

/** The last assistant message of a provider turn is the one that shows the label. */
export function messageIdsShowingTurnUsage(
  rows: ReadonlyArray<{
    readonly kind: string;
    readonly message?: { readonly id: string };
    readonly projectedItem?: {
      readonly item: { readonly type?: string; readonly providerTurnId?: string | null };
    };
  }>,
): ReadonlySet<string> {
  const lastMessageIdByTurn = new Map<string, string>();
  for (const row of rows) {
    if (row.kind !== "message" && row.kind !== "assistant-meta") continue;
    const item = row.projectedItem?.item;
    if (item?.type !== "assistant_message") continue;
    const turnId = item.providerTurnId;
    const messageId = row.message?.id;
    if (!turnId || !messageId) continue;
    lastMessageIdByTurn.set(turnId, messageId);
  }
  return new Set(lastMessageIdByTurn.values());
}

type IndexedProviderTurn = Pick<
  OrchestrationV2ProviderTurn,
  "id" | "turnTokenUsage" | "tokenUsage"
> &
  Partial<Pick<OrchestrationV2ProviderTurn, "providerThreadId" | "ordinal">>;

/**
 * `tokenUsage` samples one request, so on a session's first turn its input (uncached, cache read,
 * and cache write together) is the static prefix plus the opening exchange: an upper bound.
 */
function firstTurnPrefixByProviderThread(
  turns: ReadonlyArray<IndexedProviderTurn>,
): ReadonlyMap<string, { readonly turnId: ProviderTurnId; readonly tokens: number }> {
  const first = new Map<string, IndexedProviderTurn>();
  for (const turn of turns) {
    if (turn.providerThreadId === undefined || turn.ordinal === undefined) continue;
    const held = first.get(turn.providerThreadId);
    if (held?.ordinal === undefined || turn.ordinal < held.ordinal) {
      first.set(turn.providerThreadId, turn);
    }
  }
  const prefixes = new Map<string, { readonly turnId: ProviderTurnId; readonly tokens: number }>();
  for (const [providerThreadId, turn] of first) {
    const tokens = turn.tokenUsage?.inputTokens;
    if (tokens !== undefined && tokens > 0) {
      prefixes.set(providerThreadId, { turnId: turn.id, tokens });
    }
  }
  return prefixes;
}

export function indexTurnUsageByProviderTurnId(
  turns: ReadonlyArray<IndexedProviderTurn> | undefined,
): ReadonlyMap<ProviderTurnId, TandemTurnUsage> {
  const byTurnId = new Map<ProviderTurnId, TandemTurnUsage>();
  const prefixes = firstTurnPrefixByProviderThread(turns ?? []);
  for (const turn of turns ?? []) {
    const usage = tandemTurnUsageFromProviderTurn(turn.turnTokenUsage ?? turn.tokenUsage);
    if (!usage) continue;
    const prefix =
      turn.providerThreadId === undefined ? undefined : prefixes.get(turn.providerThreadId);
    const promptCacheTtlMs = turn.tokenUsage?.promptCacheTtlMs;
    byTurnId.set(turn.id, {
      ...usage,
      ...(promptCacheTtlMs !== undefined ? { promptCacheTtlMs } : {}),
      ...(prefix !== undefined
        ? {
            prefix: {
              tokens: prefix.tokens,
              bloated: prefix.tokens >= PREFIX_BLOAT_THRESHOLD_TOKENS,
              measuredHere: prefix.turnId === turn.id,
            },
          }
        : {}),
    });
  }
  return byTurnId;
}

export function formatTurnUsageLabel(usage: TandemTurnUsage): string {
  return `${formatContextWindowTokens(usage.totalTokens)} tokens`;
}

/** Cache reads as a share of all input, when the provider split them out. */
export function turnCacheHitRatio(usage: TandemTurnUsage): number | null {
  if (usage.inputTokens === undefined || usage.inputTokens <= 0) return null;
  if (usage.cachedInputTokens === undefined) return null;
  return Math.min(1, usage.cachedInputTokens / usage.inputTokens);
}

export function formatCacheTtl(ttlMs: number): string {
  const minutes = Math.round(ttlMs / 60_000);
  return minutes >= 60 && minutes % 60 === 0 ? `${minutes / 60}h` : `${minutes}m`;
}

export type TurnUsageBreakdownRow = {
  readonly label: string;
  readonly value: string;
  readonly tone?: "warning";
};

export type TurnUsageBreakdownSection = {
  readonly title: string;
  readonly rows: ReadonlyArray<TurnUsageBreakdownRow>;
  readonly note?: string;
};

const count = (value: number) => value.toLocaleString();

export function turnUsageBreakdown(usage: TandemTurnUsage): TurnUsageBreakdownSection[] {
  const sections: TurnUsageBreakdownSection[] = [];

  const mainRows: TurnUsageBreakdownRow[] = [];
  if (usage.inputTokens !== undefined) {
    mainRows.push({ label: "Input", value: count(usage.inputTokens) });
  }
  if (usage.outputTokens !== undefined) {
    mainRows.push({ label: "Output", value: count(usage.outputTokens) });
  }
  if (usage.reasoningOutputTokens !== undefined) {
    mainRows.push({ label: "Reasoning", value: count(usage.reasoningOutputTokens) });
  }
  sections.push({ title: `Main agent · ${count(usage.totalTokens)} tokens`, rows: mainRows });

  const cacheRows: TurnUsageBreakdownRow[] = [];
  if (usage.cachedInputTokens !== undefined) {
    cacheRows.push({ label: "Cache read", value: count(usage.cachedInputTokens) });
  }
  if (usage.cacheCreationTokens !== undefined) {
    cacheRows.push({ label: "Cache write", value: count(usage.cacheCreationTokens) });
  }
  const hitRatio = turnCacheHitRatio(usage);
  if (hitRatio !== null) {
    cacheRows.push({ label: "Cache hit", value: `${Math.round(hitRatio * 100)}%` });
  }
  if (usage.promptCacheTtlMs !== undefined) {
    cacheRows.push({ label: "Cache TTL", value: formatCacheTtl(usage.promptCacheTtlMs) });
  }
  if (cacheRows.length > 0) sections.push({ title: "Prompt cache", rows: cacheRows });

  if (usage.prefix !== undefined) {
    sections.push({
      title: "Turn-1 prefix",
      rows: [
        {
          label: usage.prefix.bloated ? "Prefix (large)" : "Prefix",
          value: `${count(usage.prefix.tokens)} tokens`,
          ...(usage.prefix.bloated ? { tone: "warning" as const } : {}),
        },
      ],
      note: usage.prefix.bloated
        ? `Over ${formatContextWindowTokens(PREFIX_BLOAT_THRESHOLD_TOKENS)} before any work: trim CLAUDE.md, MCP servers, or skills. Every request resends it.`
        : "System prompt, tools, MCP, skills, and memory files plus the first exchange, measured on this session's first turn.",
    });
  }

  if (usage.advisor !== undefined) {
    const advisor = usage.advisor;
    sections.push({
      title: `Advisor · ${advisor.calls} ${advisor.calls === 1 ? "call" : "calls"}`,
      rows: [
        ...(advisor.models.length > 0
          ? [{ label: "Model", value: advisor.models.join(", ") }]
          : []),
        {
          label: "Input",
          value: count(advisor.inputTokens + advisor.cacheReadTokens + advisor.cacheCreationTokens),
        },
        { label: "Output", value: count(advisor.outputTokens) },
      ],
      note: "Billed at the advisor model's rates, separately from the main agent.",
    });
  }

  if (usage.otherUsage !== undefined) {
    const other = usage.otherUsage;
    if (other.inputTokens + other.outputTokens > 0) {
      sections.push({
        title: "Other provider usage",
        rows: [
          { label: "Input", value: count(other.inputTokens) },
          { label: "Output", value: count(other.outputTokens) },
        ],
        note: "Subagents, compaction, and other work outside the main agent, from the provider's ledger.",
      });
    }
  }

  return sections;
}

export function formatTurnUsageDetail(usage: TandemTurnUsage): string {
  const parts = [
    `Provider-reported usage for this turn: ${usage.totalTokens.toLocaleString()} tokens`,
  ];
  if (usage.inputTokens !== undefined) parts.push(`Input: ${usage.inputTokens.toLocaleString()}`);
  if (usage.cachedInputTokens !== undefined) {
    parts.push(`Cached: ${usage.cachedInputTokens.toLocaleString()}`);
  }
  if (usage.outputTokens !== undefined) {
    parts.push(`Output: ${usage.outputTokens.toLocaleString()}`);
  }
  if (usage.reasoningOutputTokens !== undefined) {
    parts.push(`Reasoning: ${usage.reasoningOutputTokens.toLocaleString()}`);
  }
  if (usage.prefix?.bloated) {
    parts.push(`Large turn-1 prefix: ${usage.prefix.tokens.toLocaleString()}`);
  }
  if (usage.advisor !== undefined) {
    parts.push(`Advisor calls: ${usage.advisor.calls}`);
  }
  return parts.join(" · ");
}
