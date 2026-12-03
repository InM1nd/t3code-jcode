/**
 * Read-only reports from two optional local CLIs: `loadout check --json` (always-on prefix budget,
 * drift, MCP health) and `cost-forensics --json` (where Claude Code spend went). Both binaries may
 * be absent; results carry `available: false` instead of failing.
 */
import * as Schema from "effect/Schema";
import * as Rpc from "effect/rpc/Rpc";
import * as RpcGroup from "effect/rpc/RpcGroup";

import { EnvironmentAuthorizationError } from "./auth.ts";

export const LOADOUT_FORENSICS_WS_METHODS = {
  loadoutCheck: "loadoutForensics.loadoutCheck",
  costForensics: "loadoutForensics.costForensics",
} as const;

export const LoadoutStatus = Schema.Literals(["ok", "warn", "over_budget", "drift", "error"]);
export type LoadoutStatus = typeof LoadoutStatus.Type;

export const LoadoutItem = Schema.Struct({
  provider: Schema.String,
  kind: Schema.String,
  name: Schema.String,
  alwaysOnTokens: Schema.Number,
  source: Schema.String,
  confidence: Schema.String,
  status: Schema.String,
  detail: Schema.String,
});
export type LoadoutItem = typeof LoadoutItem.Type;

export const LoadoutMcpHealth = Schema.Struct({
  name: Schema.String,
  /** `ok`, `http`, or a broken state such as `missing_binary`. */
  status: Schema.String,
  detail: Schema.String,
});
export type LoadoutMcpHealth = typeof LoadoutMcpHealth.Type;

export const LoadoutCheckReport = Schema.Struct({
  schemaVersion: Schema.Literal(1),
  host: Schema.NullOr(Schema.String),
  project: Schema.NullOr(Schema.String),
  budgetTokens: Schema.NullOr(Schema.Number),
  warnTokens: Schema.NullOr(Schema.Number),
  estimatedAlwaysOnTokens: Schema.Number,
  status: LoadoutStatus,
  fingerprint: Schema.String,
  items: Schema.Array(LoadoutItem),
  drifts: Schema.Array(
    Schema.Struct({
      kind: Schema.String,
      name: Schema.String,
      expected: Schema.String,
      actual: Schema.String,
      scope: Schema.String,
    }),
  ),
  mcpHealth: Schema.Array(LoadoutMcpHealth),
  secretErrors: Schema.Array(
    Schema.Struct({ path: Schema.String, key: Schema.String, message: Schema.String }),
  ),
  warnings: Schema.Array(Schema.String),
});
export type LoadoutCheckReport = typeof LoadoutCheckReport.Type;

export const LoadoutCheckResult = Schema.Struct({
  available: Schema.Boolean,
  binaryPath: Schema.optional(Schema.String),
  report: Schema.optional(LoadoutCheckReport),
  error: Schema.optional(Schema.String),
});
export type LoadoutCheckResult = typeof LoadoutCheckResult.Type;

export const LoadoutCheckInput = Schema.Struct({
  projectPath: Schema.optional(Schema.String),
  host: Schema.optional(Schema.String),
});
export type LoadoutCheckInput = typeof LoadoutCheckInput.Type;

const TokenCounts = Schema.Struct({
  input: Schema.Number,
  cacheCreation: Schema.Number,
  cacheCreation5m: Schema.Number,
  cacheCreation1h: Schema.Number,
  cacheRead: Schema.Number,
  output: Schema.Number,
});

/** Per-cause `evidence` and per-turn rows are dropped on decode to keep the wire small. */
export const CostForensicsReport = Schema.Struct({
  schemaVersion: Schema.Literal(1),
  rates: Schema.Struct({
    /** File path, or `"none"` when the CLI found no rates. */
    source: Schema.String,
    fetchedAt: Schema.String,
    sha256: Schema.String,
  }),
  summary: Schema.Struct({
    sessionsAnalyzed: Schema.Number,
    totalTurns: Schema.Number,
    totalCostUsd: Schema.Number,
    executorCostUsd: Schema.Number,
    advisorCostUsd: Schema.Number,
    cacheHitRate: Schema.Number,
    avgTurn1PrefixTokens: Schema.Number,
    executorTokens: TokenCounts,
    advisorTokens: TokenCounts,
  }),
  causes: Schema.Array(
    Schema.Struct({
      kind: Schema.String,
      title: Schema.String,
      costUsd: Schema.Number,
      shareOfTotalPct: Schema.Number,
      occurrences: Schema.Number,
    }),
  ),
  recommendations: Schema.Array(
    Schema.Struct({
      kind: Schema.String,
      /** `actionable` or `inconclusive`. */
      status: Schema.String,
      summary: Schema.String,
      savingsUsdMin: Schema.Number,
      savingsUsdMax: Schema.Number,
      savingsPctMin: Schema.Number,
      savingsPctMax: Schema.Number,
      assumptions: Schema.Struct({
        observedTtl: Schema.String,
        handoffTokensRange: Schema.Array(Schema.Number),
        advisorIncluded: Schema.Array(Schema.Boolean),
      }),
      reason: Schema.String,
    }),
  ),
  warnings: Schema.Array(Schema.String),
});
export type CostForensicsReport = typeof CostForensicsReport.Type;

export const CostForensicsResult = Schema.Struct({
  available: Schema.Boolean,
  /** The rates file the CLI priced with differs from this server's cached LiteLLM rates. */
  ratesMismatch: Schema.Boolean,
  report: Schema.optional(CostForensicsReport),
  error: Schema.optional(Schema.String),
});
export type CostForensicsResult = typeof CostForensicsResult.Type;

export const CostForensicsInput = Schema.Struct({
  /** `7d`, `12h`, `30` (days) or a date. */
  since: Schema.optional(Schema.String.check(Schema.isPattern(/^[0-9A-Za-z:.+-]{1,40}$/))),
  /** A Claude session id; analyzes that one transcript instead of a window. */
  sessionId: Schema.optional(Schema.String.check(Schema.isPattern(/^[0-9A-Za-z-]{8,64}$/))),
  projectPath: Schema.optional(Schema.String),
});
export type CostForensicsInput = typeof CostForensicsInput.Type;

export const LoadoutForensicsRpcGroup = RpcGroup.make(
  Rpc.make(LOADOUT_FORENSICS_WS_METHODS.loadoutCheck, {
    payload: LoadoutCheckInput,
    success: LoadoutCheckResult,
    error: EnvironmentAuthorizationError,
  }),
  Rpc.make(LOADOUT_FORENSICS_WS_METHODS.costForensics, {
    payload: CostForensicsInput,
    success: CostForensicsResult,
    error: EnvironmentAuthorizationError,
  }),
);
