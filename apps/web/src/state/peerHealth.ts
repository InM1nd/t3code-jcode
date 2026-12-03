import { PEER_HEALTH_WS_METHODS } from "@t3tools/contracts";
import { createEnvironmentRpcQueryAtomFamily } from "@t3tools/client-runtime/state/runtime";

import { connectionAtomRuntime } from "../connection/runtime";

/** Refetches once a minute only while a health strip reads it; idle atoms stop. */
export const peerHealth = createEnvironmentRpcQueryAtomFamily(connectionAtomRuntime, {
  label: "peer-health:get",
  tag: PEER_HEALTH_WS_METHODS.get,
  staleTimeMs: 15_000,
  idleTtlMs: 5_000,
  refreshIntervalMs: 60_000,
});
