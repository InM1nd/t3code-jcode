import { CACHE_GUARD_WS_METHODS } from "@t3tools/contracts";
import {
  createEnvironmentRpcCommand,
  createEnvironmentRpcQueryAtomFamily,
} from "@t3tools/client-runtime/state/runtime";

import { connectionAtomRuntime } from "../connection/runtime";

export const cacheGuardThreads = createEnvironmentRpcQueryAtomFamily(connectionAtomRuntime, {
  label: "cache-guard:list",
  tag: CACHE_GUARD_WS_METHODS.list,
  staleTimeMs: 30_000,
  refreshIntervalMs: 60_000,
});

export const cacheGuardKeepWarm = createEnvironmentRpcCommand(connectionAtomRuntime, {
  label: "cache-guard:keep-warm",
  tag: CACHE_GUARD_WS_METHODS.keepWarm,
});

export const cacheGuardRequestHandoff = createEnvironmentRpcCommand(connectionAtomRuntime, {
  label: "cache-guard:request-handoff",
  tag: CACHE_GUARD_WS_METHODS.requestHandoff,
});
