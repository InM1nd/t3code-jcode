import { PEER_HEALTH_WS_METHODS } from "@t3tools/contracts";
import type * as Effect from "effect/Effect";
import type * as SqlClient from "effect/sql/SqlClient";

import { readPeerHealth, sampleHost, type HostSample } from "./peerHealth.ts";

/** Websocket handlers for the peer-health RPC. Spread into the fork handler map. */
export const makePeerHealthRpcHandlers = (
  sql: SqlClient.SqlClient,
  host: Effect.Effect<HostSample> = sampleHost,
) => ({
  [PEER_HEALTH_WS_METHODS.get]: (_input: {}) => readPeerHealth(sql, host),
});
