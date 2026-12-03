import type { CacheGuardThread } from "@t3tools/contracts";

/** A whole, non-negative number typed into a settings field, or null to keep the old value. */
export function parseCacheGuardCount(text: string): number | null {
  const normalized = text.trim().replaceAll(/[\s,_]/g, "");
  if (!/^\d+$/.test(normalized)) return null;
  const value = Number(normalized);
  return Number.isSafeInteger(value) ? value : null;
}

/** Whole minutes until the cache expires, rounded down; 0 once it is under a minute. */
export function cacheGuardMinutesLeft(cacheExpiresAt: string, nowMs: number): number {
  return Math.max(0, Math.floor((Date.parse(cacheExpiresAt) - nowMs) / 60_000));
}

export const formatCacheGuardTokens = (tokens: number) => `${Math.round(tokens / 1000)}k`;

/** Threads still worth showing at `nowMs`, soonest expiry first. */
export function visibleCacheGuardThreads(
  threads: ReadonlyArray<CacheGuardThread>,
  nowMs: number,
): ReadonlyArray<CacheGuardThread> {
  return threads
    .filter((thread) => Date.parse(thread.cacheExpiresAt) > nowMs)
    .toSorted((left, right) => Date.parse(left.cacheExpiresAt) - Date.parse(right.cacheExpiresAt));
}
