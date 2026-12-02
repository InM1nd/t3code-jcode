/** Per-method metadata for `ForkRpcGroup`, spread into the upstream RPC tables. */
import {
  AuthOrchestrationOperateScope,
  AuthOrchestrationReadScope,
  BOARD_WS_METHODS,
  LOCAL_DOMAINS_WS_METHODS,
  WIP_SYNC_WS_METHODS,
  WORK_MODE_WS_METHODS,
} from "@t3tools/contracts";

export const FORK_RPC_REQUIRED_SCOPES = {
  [BOARD_WS_METHODS.boardList]: AuthOrchestrationReadScope,
  [BOARD_WS_METHODS.boardSubscribe]: AuthOrchestrationReadScope,
  [BOARD_WS_METHODS.boardUpsert]: AuthOrchestrationOperateScope,
  [BOARD_WS_METHODS.boardHandoff]: AuthOrchestrationOperateScope,
  [BOARD_WS_METHODS.boardArchive]: AuthOrchestrationOperateScope,
  [BOARD_WS_METHODS.boardRestore]: AuthOrchestrationOperateScope,
  [BOARD_WS_METHODS.boardDelete]: AuthOrchestrationOperateScope,
  [BOARD_WS_METHODS.activityList]: AuthOrchestrationReadScope,
  [BOARD_WS_METHODS.megathreadUsage]: AuthOrchestrationReadScope,
  [WORK_MODE_WS_METHODS.get]: AuthOrchestrationReadScope,
  [WORK_MODE_WS_METHODS.subscribe]: AuthOrchestrationReadScope,
  [WORK_MODE_WS_METHODS.set]: AuthOrchestrationOperateScope,
  [LOCAL_DOMAINS_WS_METHODS.list]: AuthOrchestrationReadScope,
  [LOCAL_DOMAINS_WS_METHODS.publish]: AuthOrchestrationOperateScope,
  [LOCAL_DOMAINS_WS_METHODS.unpublish]: AuthOrchestrationOperateScope,
  // Exports carry file contents and applies write checkouts, so both need operate.
  [WIP_SYNC_WS_METHODS.export]: AuthOrchestrationOperateScope,
  [WIP_SYNC_WS_METHODS.exportBranchDiff]: AuthOrchestrationOperateScope,
  [WIP_SYNC_WS_METHODS.applyToWorktree]: AuthOrchestrationOperateScope,
  [WIP_SYNC_WS_METHODS.applyPatch]: AuthOrchestrationOperateScope,
} as const;

export const FORK_RPC_AGGREGATES = {
  [BOARD_WS_METHODS.boardList]: "board",
  [BOARD_WS_METHODS.boardSubscribe]: "board",
  [BOARD_WS_METHODS.boardUpsert]: "board",
  [BOARD_WS_METHODS.boardHandoff]: "board",
  [BOARD_WS_METHODS.boardArchive]: "board",
  [BOARD_WS_METHODS.boardRestore]: "board",
  [BOARD_WS_METHODS.boardDelete]: "board",
  [BOARD_WS_METHODS.activityList]: "activity",
  [BOARD_WS_METHODS.megathreadUsage]: "board",
  [WORK_MODE_WS_METHODS.get]: "workMode",
  [WORK_MODE_WS_METHODS.subscribe]: "workMode",
  [WORK_MODE_WS_METHODS.set]: "workMode",
  [LOCAL_DOMAINS_WS_METHODS.list]: "localDomains",
  [LOCAL_DOMAINS_WS_METHODS.publish]: "localDomains",
  [LOCAL_DOMAINS_WS_METHODS.unpublish]: "localDomains",
  [WIP_SYNC_WS_METHODS.export]: "wipSync",
  [WIP_SYNC_WS_METHODS.exportBranchDiff]: "wipSync",
  [WIP_SYNC_WS_METHODS.applyToWorktree]: "wipSync",
  [WIP_SYNC_WS_METHODS.applyPatch]: "wipSync",
} as const;
