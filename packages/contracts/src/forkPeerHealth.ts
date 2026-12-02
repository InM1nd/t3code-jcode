/**
 * A lightweight health snapshot of the answering environment, so a client
 * connected to several machines can tell which one is free for more work.
 */
import * as Schema from "effect/Schema";
import * as Rpc from "effect/rpc/Rpc";
import * as RpcGroup from "effect/rpc/RpcGroup";

import { EnvironmentAuthorizationError } from "./auth.ts";
import { IsoDateTime } from "./baseSchemas.ts";

export const PEER_HEALTH_WS_METHODS = {
  get: "peerHealth.get",
} as const;

export class PeerHealthError extends Schema.TaggedError<PeerHealthError>()("PeerHealthError", {
  message: Schema.String,
}) {}

const NonNegativeNumber = Schema.Number.check(Schema.isGreaterThanOrEqualTo(0));
const NonNegativeInt = Schema.Int.check(Schema.isGreaterThanOrEqualTo(0));

export const PeerHealthSnapshot = Schema.Struct({
  hostname: Schema.String,
  platform: Schema.String,
  uptimeSeconds: NonNegativeNumber,
  memoryTotalBytes: NonNegativeNumber,
  memoryFreeBytes: NonNegativeNumber,
  memoryUsedPercent: Schema.Number.check(Schema.isBetween({ minimum: 0, maximum: 100 })),
  cpuCount: NonNegativeInt,
  /** Null where the OS has no load average (Windows reports zeros). */
  loadAvg1m: Schema.NullOr(NonNegativeNumber),
  activeWorkerCount: NonNegativeInt,
  sampledAt: IsoDateTime,
});
export type PeerHealthSnapshot = typeof PeerHealthSnapshot.Type;

export const PeerHealthRpcGroup = RpcGroup.make(
  Rpc.make(PEER_HEALTH_WS_METHODS.get, {
    payload: Schema.Struct({}),
    success: PeerHealthSnapshot,
    error: Schema.Union([PeerHealthError, EnvironmentAuthorizationError]),
  }),
);
