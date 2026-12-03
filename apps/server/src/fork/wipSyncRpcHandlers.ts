import { WIP_SYNC_WS_METHODS } from "@t3tools/contracts";

import type * as WipSync from "./wipSync.ts";

/** Websocket handlers for the WIP sync RPCs. Spread into the fork handler group. */
export const makeWipSyncRpcHandlers = (wipSync: WipSync.WipSync["Service"]) => ({
  [WIP_SYNC_WS_METHODS.export]: wipSync.exportWip,
  [WIP_SYNC_WS_METHODS.exportBranchDiff]: wipSync.exportBranchDiff,
  [WIP_SYNC_WS_METHODS.applyToWorktree]: wipSync.applyToWorktree,
  [WIP_SYNC_WS_METHODS.applyPatch]: wipSync.applyPatch,
});
