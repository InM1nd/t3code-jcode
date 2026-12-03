/** Fork layers that server.ts wires in, one line per mount point. */
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";

import { LocalDomains } from "../localDomains.ts";
import * as ProjectionStoreV2 from "../orchestration-v2/ProjectionStore.ts";
import { TurnContextPrompts, registerTurnPortScan } from "../orchestration-v2/turnContextPrompt.ts";
import * as TerminalSessionRegistry from "../persistence/TerminalSessionRegistry.ts";
import * as PortScanner from "../preview/PortScanner.ts";
import * as BoardService from "../projectBoard/BoardService.ts";
import * as WorkModeService from "../workMode/WorkModeService.ts";
import * as CacheGuardService from "./CacheGuardService.ts";
import * as LoadoutForensics from "./loadoutForensics.ts";
import * as WipSync from "./wipSync.ts";

/** Lets the next boot reap PTY processes a crash left behind. */
export const layerTerminalSessionRegistry = TerminalSessionRegistry.layer;

export const layerTurnContextPromptsOn = Layer.succeed(TurnContextPrompts, true);

/** Members of the runtime core's merge; only the websocket handlers read `LocalDomains`. */
export const layerRuntimeCore = Layer.mergeAll(
  Layer.effectDiscard(
    Effect.gen(function* () {
      const ports = yield* PortScanner.PortDiscovery;
      registerTurnPortScan((urls) => ports.scan(urls));
    }),
  ),
  LocalDomains.layer,
);

export const layerRouteServices = Layer.mergeAll(
  BoardService.layer,
  WorkModeService.layer,
  CacheGuardService.layer.pipe(Layer.provide(ProjectionStoreV2.layer)),
  WipSync.layer,
  LoadoutForensics.layer,
);
