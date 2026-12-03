import { WIP_SYNC_WS_METHODS } from "@t3tools/contracts";
import { createEnvironmentRpcCommand } from "@t3tools/client-runtime/state/runtime";

import { connectionAtomRuntime } from "../connection/runtime";

export const wipSyncCommands = {
  export: createEnvironmentRpcCommand(connectionAtomRuntime, {
    label: "wip-sync:export",
    tag: WIP_SYNC_WS_METHODS.export,
  }),
  exportBranchDiff: createEnvironmentRpcCommand(connectionAtomRuntime, {
    label: "wip-sync:export-branch-diff",
    tag: WIP_SYNC_WS_METHODS.exportBranchDiff,
  }),
  applyToWorktree: createEnvironmentRpcCommand(connectionAtomRuntime, {
    label: "wip-sync:apply-to-worktree",
    tag: WIP_SYNC_WS_METHODS.applyToWorktree,
  }),
  applyPatch: createEnvironmentRpcCommand(connectionAtomRuntime, {
    label: "wip-sync:apply-patch",
    tag: WIP_SYNC_WS_METHODS.applyPatch,
  }),
};
