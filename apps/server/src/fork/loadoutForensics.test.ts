import { describe, expect, it } from "@effect/vitest";
import * as Effect from "effect/Effect";

import {
  claudeProjectSlug,
  makeLoadoutForensics,
  type LoadoutForensicsDeps,
  type ToolRunOutput,
} from "./loadoutForensics.ts";

const loadoutReport = (status: string) => ({
  schemaVersion: 1,
  host: null,
  project: null,
  budgetTokens: 8000,
  warnTokens: 6000,
  estimatedAlwaysOnTokens: 9100,
  status,
  fingerprint: "abc",
  items: [
    {
      provider: "claude",
      kind: "plugin",
      name: "caveman@caveman",
      alwaysOnTokens: 1233,
      source: "static",
      confidence: "low",
      status: "ok",
      detail: "v5.1.0 (user)",
    },
  ],
  drifts:
    status === "drift"
      ? [{ kind: "plugin_enabled", name: "x", expected: "on", actual: "off", scope: "user" }]
      : [],
  mcpHealth: [{ name: "codebase-memory-mcp", status: "ok", detail: "/bin/x" }],
  secretErrors: [],
  warnings: [],
});

const costReport = (sha256: string) => ({
  schemaVersion: 1,
  rates: { source: "/state/usage-model-rates.json", fetchedAt: "2026-12-03T02:13:29Z", sha256 },
  summary: {
    sessionsAnalyzed: 2,
    totalTurns: 10,
    totalCostUsd: 12.5,
    executorCostUsd: 10,
    advisorCostUsd: 2.5,
    cacheHitRate: 0.95,
    avgTurn1PrefixTokens: 51702,
    executorTokens: {
      input: 1,
      cacheCreation: 2,
      cacheCreation5m: 1,
      cacheCreation1h: 1,
      cacheRead: 3,
      output: 4,
    },
    advisorTokens: {
      input: 0,
      cacheCreation: 0,
      cacheCreation5m: 0,
      cacheCreation1h: 0,
      cacheRead: 0,
      output: 0,
    },
  },
  causes: [
    {
      kind: "static_prefix_tax",
      title: "Static prefix tax",
      costUsd: 2,
      shareOfTotalPct: 16,
      occurrences: 2,
      evidence: [{ taxTokens: 1 }],
    },
  ],
  recommendations: [],
  warnings: [],
});

const ok = (stdout: unknown, code = 0): ToolRunOutput => ({
  stdout: typeof stdout === "string" ? stdout : JSON.stringify(stdout),
  stderr: "",
  code,
  timedOut: false,
});

const makeDeps = (overrides: Partial<LoadoutForensicsDeps> = {}) => {
  const calls: Array<{ command: string; args: ReadonlyArray<string>; cwd: string }> = [];
  const deps: LoadoutForensicsDeps = {
    which: (name) => Effect.succeed(`/home/u/.local/bin/${name}`),
    run: (input) => {
      calls.push(input);
      return Effect.succeed(ok(loadoutReport("ok")));
    },
    readRates: Effect.succeed({ path: "/state/usage-model-rates.json", sha256: "aaa" }),
    findSessionTranscript: () => Effect.succeed(null),
    claudeProjectsDir: "/home/u/.claude/projects",
    homeDir: "/home/u",
    ...overrides,
  };
  return { deps, calls };
};

describe("loadoutForensics.checkLoadout", () => {
  it.effect("reports unavailable without running anything when loadout is missing", () =>
    Effect.gen(function* () {
      const { deps, calls } = makeDeps({ which: () => Effect.succeed(null) });
      const result = yield* makeLoadoutForensics(deps).checkLoadout({});
      expect(result).toEqual({ available: false });
      expect(calls).toEqual([]);
    }),
  );

  it.effect("parses an ok report and only ever runs `check --json`", () =>
    Effect.gen(function* () {
      const { deps, calls } = makeDeps();
      const result = yield* makeLoadoutForensics(deps).checkLoadout({
        projectPath: "/work/repo",
        host: "pc",
      });
      expect(result.available).toBe(true);
      expect(result.report?.status).toBe("ok");
      expect(result.error).toBeUndefined();
      expect(calls).toEqual([
        {
          command: "/home/u/.local/bin/loadout",
          args: ["check", "--json", "--project=/work/repo", "--host=pc"],
          cwd: "/work/repo",
          timeoutMs: 5_000,
        },
      ]);
    }),
  );

  it.effect.each([
    ["drift", 2],
    ["over_budget", 3],
    ["error", 1],
  ] as const)("keeps the stdout report when loadout reports %s with exit %d", ([status, code]) =>
    Effect.gen(function* () {
      const { deps } = makeDeps({
        run: () => Effect.succeed(ok(loadoutReport(status), code)),
      });
      const result = yield* makeLoadoutForensics(deps).checkLoadout({});
      expect(result.report?.status).toBe(status);
      expect(result.error).toBeUndefined();
    }),
  );

  it.effect("turns a timeout into an error field", () =>
    Effect.gen(function* () {
      const { deps } = makeDeps({
        run: () => Effect.succeed({ stdout: "", stderr: "", code: null, timedOut: true }),
      });
      const result = yield* makeLoadoutForensics(deps).checkLoadout({});
      expect(result).toEqual({
        available: true,
        binaryPath: "/home/u/.local/bin/loadout",
        error: "loadout timed out",
      });
    }),
  );

  it.effect("reports stderr when stdout is not a report", () =>
    Effect.gen(function* () {
      const { deps } = makeDeps({
        run: () =>
          Effect.succeed({
            stdout: "not json",
            stderr: "\nError: bad manifest loadout.toml\n",
            code: 1,
            timedOut: false,
          }),
      });
      const result = yield* makeLoadoutForensics(deps).checkLoadout({});
      expect(result.report).toBeUndefined();
      expect(result.error).toBe("Error: bad manifest loadout.toml");
    }),
  );

  it.effect("rejects an unknown schema version", () =>
    Effect.gen(function* () {
      const { deps } = makeDeps({
        run: () => Effect.succeed(ok({ ...loadoutReport("ok"), schemaVersion: 2 })),
      });
      const result = yield* makeLoadoutForensics(deps).checkLoadout({});
      expect(result.report).toBeUndefined();
      expect(result.error).toContain("unreadable output");
    }),
  );

  it.effect("reports a spawn failure as an error field", () =>
    Effect.gen(function* () {
      const { deps } = makeDeps({ run: () => Effect.succeed(null) });
      const result = yield* makeLoadoutForensics(deps).checkLoadout({});
      expect(result.error).toBe("loadout could not start");
    }),
  );
});

describe("loadoutForensics.analyzeCostForensics", () => {
  it.effect("reports unavailable when cost-forensics is missing", () =>
    Effect.gen(function* () {
      const { deps } = makeDeps({ which: () => Effect.succeed(null) });
      const result = yield* makeLoadoutForensics(deps).analyzeCostForensics({});
      expect(result).toEqual({ available: false, ratesMismatch: false });
    }),
  );

  it.effect("passes the cached rates and matches their sha256", () =>
    Effect.gen(function* () {
      const { deps, calls } = makeDeps({
        run: (input) => {
          calls.push(input);
          return Effect.succeed(ok(costReport("aaa")));
        },
      });
      const result = yield* makeLoadoutForensics(deps).analyzeCostForensics({});
      expect(result.ratesMismatch).toBe(false);
      expect(result.report?.summary.advisorCostUsd).toBe(2.5);
      expect(result.report?.causes[0]).not.toHaveProperty("evidence");
      expect(calls[0]?.args).toEqual([
        "analyze",
        "--json",
        "--top=1",
        "--since=7d",
        "--rates=/state/usage-model-rates.json",
      ]);
    }),
  );

  it.effect("flags a rates mismatch", () =>
    Effect.gen(function* () {
      const { deps } = makeDeps({ run: () => Effect.succeed(ok(costReport("bbb"))) });
      const result = yield* makeLoadoutForensics(deps).analyzeCostForensics({});
      expect(result.ratesMismatch).toBe(true);
    }),
  );

  it.effect("omits --rates and never flags a mismatch without a local rates file", () =>
    Effect.gen(function* () {
      const { deps, calls } = makeDeps({
        readRates: Effect.succeed(null),
        run: (input) => {
          calls.push(input);
          return Effect.succeed(ok(costReport("bbb")));
        },
      });
      const result = yield* makeLoadoutForensics(deps).analyzeCostForensics({
        since: "30",
        projectPath: "/home/u/code/app.x",
      });
      expect(result.ratesMismatch).toBe(false);
      expect(calls[0]?.args).toEqual([
        "analyze",
        "--json",
        "--top=1",
        "--since=30",
        "--path=/home/u/.claude/projects/-home-u-code-app-x",
      ]);
    }),
  );

  it.effect("analyzes one session transcript", () =>
    Effect.gen(function* () {
      const { deps, calls } = makeDeps({
        findSessionTranscript: (id) => Effect.succeed(`/home/u/.claude/projects/p/${id}.jsonl`),
        run: (input) => {
          calls.push(input);
          return Effect.succeed(ok(costReport("aaa")));
        },
      });
      yield* makeLoadoutForensics(deps).analyzeCostForensics({ sessionId: "abcd-1234" });
      expect(calls[0]?.args.slice(0, 2)).toEqual([
        "session",
        "/home/u/.claude/projects/p/abcd-1234.jsonl",
      ]);
    }),
  );

  it.effect("reports a missing session transcript without running", () =>
    Effect.gen(function* () {
      const { deps, calls } = makeDeps();
      const result = yield* makeLoadoutForensics(deps).analyzeCostForensics({
        sessionId: "abcd-1234",
      });
      expect(result.error).toContain("No Claude transcript");
      expect(calls).toEqual([]);
    }),
  );

  it.effect("turns invalid JSON and timeouts into error fields", () =>
    Effect.gen(function* () {
      const invalid = makeDeps({ run: () => Effect.succeed(ok("{oops", 1)) });
      const bad = yield* makeLoadoutForensics(invalid.deps).analyzeCostForensics({});
      expect(bad).toEqual({
        available: true,
        ratesMismatch: false,
        error: "cost-forensics returned unreadable output (exit 1)",
      });
      const slow = makeDeps({
        run: () => Effect.succeed({ stdout: "", stderr: "", code: null, timedOut: true }),
      });
      const timedOut = yield* makeLoadoutForensics(slow.deps).analyzeCostForensics({});
      expect(timedOut.error).toBe("cost-forensics timed out");
    }),
  );
});

describe("claudeProjectSlug", () => {
  it("matches Claude Code's projects directory names", () => {
    expect(claudeProjectSlug("/home/inm1nd/code/t3code-jcode-work")).toBe(
      "-home-inm1nd-code-t3code-jcode-work",
    );
  });
});
