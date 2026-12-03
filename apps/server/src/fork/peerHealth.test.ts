import { assert, it } from "@effect/vitest";
import * as NodeServices from "@effect/platform-node/NodeServices";
import { PEER_HEALTH_WS_METHODS, PeerHealthSnapshot } from "@t3tools/contracts";
import * as HostProcess from "@t3tools/shared/HostProcess";
import * as NodeSqliteClient from "@t3tools/shared/nodeSqliteClient";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Schema from "effect/Schema";
import * as SqlClient from "effect/sql/SqlClient";

import { runMigrations } from "../persistence/Migrations.ts";
import { memoryUsedPercent, toPeerHealthSnapshot, type HostSample } from "./peerHealth.ts";
import { makePeerHealthRpcHandlers } from "./peerHealthRpcHandlers.ts";

const layer = NodeSqliteClient.layer({ filename: ":memory:" }).pipe(
  Layer.provideMerge(NodeServices.layer),
);

const encodeSnapshot = Schema.encodeSync(PeerHealthSnapshot);
const decodeSnapshot = Schema.decodeUnknownSync(PeerHealthSnapshot);

const host: HostSample = {
  hostname: "desk-pc",
  platform: "linux",
  uptimeSeconds: 3600,
  memoryTotalBytes: 32 * 1024 ** 3,
  memoryFreeBytes: 8 * 1024 ** 3,
  cpuCount: 16,
  loadAvg: [2.5, 1.5, 1],
};

it.layer(layer)("peer health", (it) => {
  it.effect("samples the live host with its platform and hostname", () =>
    Effect.gen(function* () {
      const sql = yield* SqlClient.SqlClient;
      yield* runMigrations();
      const snapshot = yield* makePeerHealthRpcHandlers(sql)
        [PEER_HEALTH_WS_METHODS.get]({})
        .pipe(
          Effect.provideService(HostProcess.Platform, "win32"),
          Effect.provideService(HostProcess.Hostname, "box"),
        );
      assert.strictEqual(snapshot.hostname, "box");
      assert.strictEqual(snapshot.platform, "win32");
      assert.strictEqual(snapshot.loadAvg1m, null);
      assert.isAtLeast(snapshot.memoryUsedPercent, 0);
      assert.isAtMost(snapshot.memoryUsedPercent, 100);
    }),
  );

  it.effect("counts threads with a preparing, starting, or running run once each", () =>
    Effect.gen(function* () {
      const sql = yield* SqlClient.SqlClient;
      yield* runMigrations();
      const run = (id: string, threadId: string, ordinal: number, status: string) => sql`
        INSERT INTO orchestration_v2_projection_runs (
          run_id, thread_id, ordinal, provider, status, requested_at, payload_json
        ) VALUES (${id}, ${threadId}, ${ordinal}, 'codex', ${status}, '2026-12-01T00:00:00.000Z', '{}')
      `;
      yield* run("a1", "a", 1, "completed");
      yield* run("a2", "a", 2, "running");
      yield* run("a3", "a", 3, "preparing");
      yield* run("b1", "b", 1, "starting");
      yield* run("c1", "c", 1, "queued");
      yield* run("d1", "d", 1, "failed");
      yield* run("e1", "e", 1, "waiting");

      const get = makePeerHealthRpcHandlers(sql, Effect.succeed(host))[PEER_HEALTH_WS_METHODS.get];
      const snapshot = yield* get({});
      assert.strictEqual(snapshot.activeWorkerCount, 2);
      assert.strictEqual(snapshot.hostname, "desk-pc");
      assert.strictEqual(snapshot.memoryUsedPercent, 75);
      assert.strictEqual(snapshot.loadAvg1m, 2.5);
      assert.strictEqual(snapshot.cpuCount, 16);

      const decoded = decodeSnapshot(JSON.parse(JSON.stringify(encodeSnapshot(snapshot))));
      assert.deepStrictEqual(decoded, snapshot);
    }),
  );
});

it("keeps memory used within 0 to 100 percent", () => {
  assert.strictEqual(memoryUsedPercent(0, 0), 0);
  assert.strictEqual(memoryUsedPercent(100, 150), 0);
  assert.strictEqual(memoryUsedPercent(100, -5), 100);
  assert.strictEqual(memoryUsedPercent(3, 1), 66.7);
  const clamped = toPeerHealthSnapshot(
    { ...host, memoryFreeBytes: host.memoryTotalBytes * 2 },
    -1,
    "1970-01-01T00:00:00.000Z",
  );
  assert.strictEqual(clamped.memoryFreeBytes, host.memoryTotalBytes);
  assert.strictEqual(clamped.memoryUsedPercent, 0);
  assert.strictEqual(clamped.activeWorkerCount, 0);
  assert.strictEqual(clamped.sampledAt, "1970-01-01T00:00:00.000Z");
});

it("reports no load average on Windows, which only returns zeros", () => {
  const snapshot = toPeerHealthSnapshot(
    { ...host, platform: "win32" },
    0,
    "1970-01-01T00:00:00.000Z",
  );
  assert.strictEqual(snapshot.loadAvg1m, null);
});
