/**
 * Samples this machine's health for `peerHealth.get`. Read on demand only: the
 * client asks while its health strip is mounted, so nothing runs in between.
 */
import * as NodeOS from "node:os";

import { PeerHealthError, type PeerHealthSnapshot } from "@t3tools/contracts";
import * as HostProcess from "@t3tools/shared/HostProcess";
import * as DateTime from "effect/DateTime";
import * as Effect from "effect/Effect";
import * as SqlClient from "effect/sql/SqlClient";

/** Run states that mean a provider is doing work on this machine right now. */
const ACTIVE_RUN_STATUSES = ["preparing", "starting", "running"] as const;

export interface HostSample {
  readonly hostname: string;
  readonly platform: string;
  readonly uptimeSeconds: number;
  readonly memoryTotalBytes: number;
  readonly memoryFreeBytes: number;
  readonly cpuCount: number;
  readonly loadAvg: ReadonlyArray<number>;
}

export const sampleHost: Effect.Effect<HostSample> = Effect.gen(function* () {
  return {
    hostname: yield* HostProcess.Hostname,
    platform: yield* HostProcess.Platform,
    uptimeSeconds: NodeOS.uptime(),
    memoryTotalBytes: NodeOS.totalmem(),
    memoryFreeBytes: NodeOS.freemem(),
    cpuCount: NodeOS.availableParallelism(),
    loadAvg: NodeOS.loadavg(),
  };
});

export function memoryUsedPercent(totalBytes: number, freeBytes: number): number {
  if (!(totalBytes > 0)) return 0;
  const used = ((totalBytes - freeBytes) / totalBytes) * 100;
  return Math.round(Math.min(100, Math.max(0, used)) * 10) / 10;
}

export function toPeerHealthSnapshot(
  host: HostSample,
  activeWorkerCount: number,
  sampledAt: string,
): PeerHealthSnapshot {
  const load = host.loadAvg[0];
  const total = Math.max(0, host.memoryTotalBytes);
  const free = Math.min(total, Math.max(0, host.memoryFreeBytes));
  return {
    hostname: host.hostname,
    platform: host.platform,
    uptimeSeconds: Math.max(0, host.uptimeSeconds),
    memoryTotalBytes: total,
    memoryFreeBytes: free,
    memoryUsedPercent: memoryUsedPercent(total, free),
    cpuCount: Math.max(0, Math.trunc(host.cpuCount)),
    loadAvg1m:
      host.platform === "win32" || load === undefined || !Number.isFinite(load)
        ? null
        : Math.max(0, load),
    activeWorkerCount: Math.max(0, Math.trunc(activeWorkerCount)),
    sampledAt,
  };
}

const countActiveWorkers = (sql: SqlClient.SqlClient) =>
  sql<{ readonly count: number }>`
    SELECT COUNT(DISTINCT thread_id) AS "count"
    FROM orchestration_v2_projection_runs
    WHERE status IN ${sql.in(ACTIVE_RUN_STATUSES)}
  `.pipe(
    Effect.map((rows) => Number(rows[0]?.count ?? 0)),
    Effect.mapError(() => new PeerHealthError({ message: "Could not count active workers." })),
  );

export const readPeerHealth = Effect.fn("PeerHealth.read")(function* (
  sql: SqlClient.SqlClient,
  host: Effect.Effect<HostSample> = sampleHost,
) {
  const activeWorkerCount = yield* countActiveWorkers(sql);
  const sampledAt = DateTime.formatIso(yield* DateTime.now);
  return toPeerHealthSnapshot(yield* host, activeWorkerCount, sampledAt);
});
