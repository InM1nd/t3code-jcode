/** Fork websocket handlers and the server-lifetime services they share across connections. */
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as SqlClient from "effect/sql/SqlClient";

import * as CacheGuardService from "./CacheGuardService.ts";
import { makeCacheGuardRpcHandlers } from "./cacheGuardRpcHandlers.ts";
import { localDomainHandlers } from "../localDomainsWs.ts";
import * as BoardService from "../projectBoard/BoardService.ts";
import { makeBoardRpcHandlers } from "../projectBoard/boardRpcHandlers.ts";
import { makeMegathreadUsageRpcHandlers } from "../projectBoard/megathreadUsage.ts";
import { makeProjectActivityRpcHandlers } from "../projectBoard/projectActivity.ts";
import * as WorkModeService from "../workMode/WorkModeService.ts";
import { makeWorkModeRpcHandlers } from "../workMode/workModeRpcHandlers.ts";
import * as WipSync from "./wipSync.ts";
import { makeWipSyncRpcHandlers } from "./wipSyncRpcHandlers.ts";
import { makePeerHealthRpcHandlers } from "./peerHealthRpcHandlers.ts";
import * as LoadoutForensics from "./loadoutForensics.ts";

/** Spread into `ServerWsRpcGroup.of` in ws.ts. */
export const makeForkWsRpcHandlers = Effect.gen(function* () {
  const board = yield* BoardService.BoardService;
  const workModes = yield* WorkModeService.WorkModeService;
  const cacheGuard = yield* CacheGuardService.CacheGuardService;
  const wipSync = yield* WipSync.WipSync;
  const loadoutForensics = yield* LoadoutForensics.LoadoutForensics;
  const sql = yield* SqlClient.SqlClient;
  const domainHandlers = yield* localDomainHandlers;
  return {
    ...domainHandlers,
    ...makeBoardRpcHandlers(board),
    ...makeProjectActivityRpcHandlers(sql, board),
    ...makeMegathreadUsageRpcHandlers(sql),
    ...makeWorkModeRpcHandlers(workModes),
    ...makeCacheGuardRpcHandlers(cacheGuard),
    ...makeWipSyncRpcHandlers(wipSync),
    ...makePeerHealthRpcHandlers(sql),
    ...LoadoutForensics.makeLoadoutForensicsRpcHandlers(loadoutForensics),
  };
});

/** Captures the server's instances so every connection shares them instead of building its own. */
export const captureForkWsServices = Effect.gen(function* () {
  const board = yield* BoardService.BoardService;
  const workModes = yield* WorkModeService.WorkModeService;
  const cacheGuard = yield* CacheGuardService.CacheGuardService;
  const wipSync = yield* WipSync.WipSync;
  const loadoutForensics = yield* LoadoutForensics.LoadoutForensics;
  return Layer.mergeAll(
    Layer.succeed(BoardService.BoardService, board),
    Layer.succeed(WorkModeService.WorkModeService, workModes),
    Layer.succeed(CacheGuardService.CacheGuardService, cacheGuard),
    Layer.succeed(WipSync.WipSync, wipSync),
    Layer.succeed(LoadoutForensics.LoadoutForensics, loadoutForensics),
  );
});
