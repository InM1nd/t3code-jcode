import { CACHE_GUARD_WS_METHODS, type ThreadId } from "@t3tools/contracts";

import type * as CacheGuard from "./CacheGuardService.ts";

/** Websocket handlers for the Cache Guard RPCs. Spread into the server group. */
export const makeCacheGuardRpcHandlers = (cacheGuard: CacheGuard.CacheGuardService["Service"]) => ({
  [CACHE_GUARD_WS_METHODS.list]: () => cacheGuard.list(),
  [CACHE_GUARD_WS_METHODS.keepWarm]: (input: { readonly threadId: ThreadId }) =>
    cacheGuard.keepWarm(input.threadId),
  [CACHE_GUARD_WS_METHODS.requestHandoff]: (input: { readonly threadId: ThreadId }) =>
    cacheGuard.requestHandoff(input.threadId),
});
