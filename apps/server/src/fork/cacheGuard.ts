import type { CacheGuardSettings, MessageId, OrchestrationV2Actor } from "@t3tools/contracts";

import {
  idleCompactionWindow,
  type IdleCompactionRecords,
} from "../orchestration-v2/IdleCompaction.ts";

export const CACHE_GUARD_PING_TEXT = "Reply with only: ok";
export const CACHE_GUARD_HANDOFF_TEXT =
  "This thread's prompt cache expires soon. Write a concise handoff summary so the work can continue in a fresh thread: the goal, what is done, key decisions, files touched, and the open next steps. Do not make further changes.";

const PING_PREFIX = "cache-guard-ping:";
const HANDOFF_PREFIX = "cache-guard-handoff:";

export const cacheGuardMessageId = (kind: "ping" | "handoff", threadId: string, runId: string) =>
  `${kind === "ping" ? PING_PREFIX : HANDOFF_PREFIX}${threadId}:${runId}`;

export type CacheGuardRunKind = "ping" | "handoff" | "human" | "other";

/** What started a completed run: one of ours, a person, or anything else (agents, schedules). */
export function cacheGuardRunKind(message: {
  readonly id: MessageId;
  readonly createdBy?: OrchestrationV2Actor | undefined;
}): CacheGuardRunKind {
  if (message.id.startsWith(PING_PREFIX)) return "ping";
  if (message.id.startsWith(HANDOFF_PREFIX)) return "handoff";
  return message.createdBy === "user" ? "human" : "other";
}

/**
 * The idle-compaction window (same eligibility and cache TTL), narrowed to
 * threads whose latest context reaches `minContextTokens`. Upstream's own
 * floor still applies below that.
 */
export function cacheGuardWindow(
  records: IdleCompactionRecords,
  nowMs: number,
  minContextTokens: number,
) {
  const window = idleCompactionWindow(records, nowMs);
  if (window === null) return null;
  const usedTokens =
    records.providerTurns
      .filter(
        (turn) =>
          turn.providerThreadId === records.thread.activeProviderThreadId &&
          turn.tokenUsage !== undefined,
      )
      .map((turn) => turn.tokenUsage!)
      .toSorted((left, right) => Date.parse(right.updatedAt) - Date.parse(left.updatedAt))[0]
      ?.usedTokens ?? 0;
  if (usedTokens < minContextTokens) return null;
  return { ...window, usedTokens };
}

export type CacheGuardAutoAction = "none" | "ping" | "handoff";

/** What to send on its own when the window opens. Never collides with upstream idle compaction. */
export function cacheGuardAutoAction(input: {
  readonly settings: CacheGuardSettings;
  readonly upstreamCompactsBeforeExpiry: boolean;
  readonly consecutivePings: number;
  readonly latestRunKind: CacheGuardRunKind;
}): CacheGuardAutoAction {
  const { settings } = input;
  if (!settings.enabled || input.upstreamCompactsBeforeExpiry) return "none";
  if (settings.mode === "warmPing") {
    return input.consecutivePings < settings.maxConsecutivePings ? "ping" : "none";
  }
  // One handoff per idle spell: never answer our own handoff with another.
  if (settings.mode === "promptHandoff") {
    return input.latestRunKind === "handoff" ? "none" : "handoff";
  }
  return "none";
}

/** Pings in a row since a person last finished a turn. */
export const nextConsecutivePings = (previous: number, kind: CacheGuardRunKind) =>
  kind === "human" ? 0 : previous;
