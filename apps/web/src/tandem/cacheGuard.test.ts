import { ThreadId } from "@t3tools/contracts";
import { describe, expect, it } from "vite-plus/test";

import {
  cacheGuardMinutesLeft,
  formatCacheGuardTokens,
  parseCacheGuardCount,
  visibleCacheGuardThreads,
} from "./cacheGuard";

const NOW_MS = Date.parse("2026-12-03T12:00:00.000Z");
const thread = (id: string, minutesLeft: number) => ({
  threadId: ThreadId.make(id),
  usedTokens: 334_000,
  cacheExpiresAt: new Date(NOW_MS + minutesLeft * 60_000).toISOString(),
  consecutivePings: 0,
  maxConsecutivePings: 2,
});

describe("cache guard helpers", () => {
  it("parses whole token counts and rejects anything else", () => {
    expect(parseCacheGuardCount("300000")).toBe(300_000);
    expect(parseCacheGuardCount(" 300,000 ")).toBe(300_000);
    expect(parseCacheGuardCount("300_000")).toBe(300_000);
    expect(parseCacheGuardCount("")).toBeNull();
    expect(parseCacheGuardCount("-1")).toBeNull();
    expect(parseCacheGuardCount("2.5")).toBeNull();
    expect(parseCacheGuardCount("lots")).toBeNull();
  });

  it("counts down in whole minutes and drops expired caches", () => {
    expect(cacheGuardMinutesLeft(thread("a", 12.9).cacheExpiresAt, NOW_MS)).toBe(12);
    expect(cacheGuardMinutesLeft(thread("a", -3).cacheExpiresAt, NOW_MS)).toBe(0);
    expect(formatCacheGuardTokens(334_400)).toBe("334k");
    const visible = visibleCacheGuardThreads(
      [thread("later", 40), thread("expired", -1), thread("sooner", 5)],
      NOW_MS,
    );
    expect(visible.map((entry) => entry.threadId)).toEqual(["sooner", "later"]);
  });
});
