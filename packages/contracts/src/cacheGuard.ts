/**
 * Fork: Cache Guard. Keeps large idle Claude threads from paying a full cache
 * rewrite after the prompt cache expires, by warning, warm-pinging, or asking
 * for a handoff summary first. See apps/server/src/fork/CacheGuardService.ts.
 */
import * as Effect from "effect/Effect";
import * as Schema from "effect/Schema";
import * as Rpc from "effect/rpc/Rpc";
import * as RpcGroup from "effect/rpc/RpcGroup";

import { EnvironmentAuthorizationError } from "./auth.ts";
import { IsoDateTime, NonNegativeInt, ThreadId } from "./baseSchemas.ts";

export const CacheGuardMode = Schema.Literals(["warn", "warmPing", "promptHandoff"]);
export type CacheGuardMode = typeof CacheGuardMode.Type;

export const CacheGuardSettings = Schema.Struct({
  enabled: Schema.Boolean.pipe(Schema.withDecodingDefaultKey(Effect.succeed(false))),
  mode: CacheGuardMode.pipe(Schema.withDecodingDefaultKey(Effect.succeed("warn" as const))),
  minContextTokens: NonNegativeInt.pipe(Schema.withDecodingDefaultKey(Effect.succeed(300_000))),
  // Two pings cost less than one full rewrite of a 300k context.
  maxConsecutivePings: NonNegativeInt.pipe(Schema.withDecodingDefaultKey(Effect.succeed(2))),
});
export type CacheGuardSettings = typeof CacheGuardSettings.Type;

export const CacheGuardSettingsPatch = Schema.Struct({
  enabled: Schema.optionalKey(Schema.Boolean),
  mode: Schema.optionalKey(CacheGuardMode),
  minContextTokens: Schema.optionalKey(NonNegativeInt),
  maxConsecutivePings: Schema.optionalKey(NonNegativeInt),
});

export const CACHE_GUARD_WS_METHODS = {
  list: "cacheGuard.list",
  keepWarm: "cacheGuard.keepWarm",
  requestHandoff: "cacheGuard.requestHandoff",
} as const;

export class CacheGuardError extends Schema.TaggedError<CacheGuardError>()("CacheGuardError", {
  message: Schema.String,
}) {}

export const CacheGuardThread = Schema.Struct({
  threadId: ThreadId,
  usedTokens: NonNegativeInt,
  cacheExpiresAt: IsoDateTime,
  consecutivePings: NonNegativeInt,
  maxConsecutivePings: NonNegativeInt,
});
export type CacheGuardThread = typeof CacheGuardThread.Type;

export const CacheGuardList = Schema.Struct({
  enabled: Schema.Boolean,
  mode: CacheGuardMode,
  threads: Schema.Array(CacheGuardThread),
});
export type CacheGuardList = typeof CacheGuardList.Type;

const cacheGuardError = Schema.Union([CacheGuardError, EnvironmentAuthorizationError]);
const threadInput = Schema.Struct({ threadId: ThreadId });

export const CacheGuardRpcGroup = RpcGroup.make(
  Rpc.make(CACHE_GUARD_WS_METHODS.list, {
    payload: Schema.Struct({}),
    success: CacheGuardList,
    error: cacheGuardError,
  }),
  Rpc.make(CACHE_GUARD_WS_METHODS.keepWarm, {
    payload: threadInput,
    success: CacheGuardThread,
    error: cacheGuardError,
  }),
  Rpc.make(CACHE_GUARD_WS_METHODS.requestHandoff, {
    payload: threadInput,
    success: Schema.Struct({ threadId: ThreadId }),
    error: cacheGuardError,
  }),
);
