/**
 * Moves uncommitted work between environments. The client exports a checkout's WIP from one
 * environment and applies it on another, so no environment ever talks to a peer directly.
 */
import * as Schema from "effect/Schema";
import * as Rpc from "effect/rpc/Rpc";
import * as RpcGroup from "effect/rpc/RpcGroup";

import { EnvironmentAuthorizationError } from "./auth.ts";
import { ProjectId, TrimmedNonEmptyString } from "./baseSchemas.ts";

export const WIP_SYNC_WS_METHODS = {
  export: "wipSync.export",
  exportBranchDiff: "wipSync.exportBranchDiff",
  applyToWorktree: "wipSync.applyToWorktree",
  applyPatch: "wipSync.applyPatch",
} as const;

/** Cap on the patch text and, separately, on the summed size of untracked file contents. */
export const WIP_SYNC_MAX_BYTES = 5 * 1024 * 1024;

export const WipSyncErrorCode = Schema.Literals([
  "workspace-not-registered",
  "no-commits",
  "too-large",
  "unsupported-file",
  "invalid-path",
  "invalid-input",
  "missing-base-commit",
  "conflict",
  "git-failed",
]);
export type WipSyncErrorCode = typeof WipSyncErrorCode.Type;

export class WipSyncError extends Schema.TaggedError<WipSyncError>()("WipSyncError", {
  code: WipSyncErrorCode,
  message: Schema.String,
  baseCommit: Schema.optional(Schema.String),
  paths: Schema.optional(Schema.Array(Schema.String)),
}) {}

export const WipSyncUntrackedFile = Schema.Struct({
  path: TrimmedNonEmptyString,
  contentBase64: Schema.String,
});
export type WipSyncUntrackedFile = typeof WipSyncUntrackedFile.Type;

export const WipSyncSnapshot = Schema.Struct({
  baseCommit: TrimmedNonEmptyString,
  branch: Schema.NullOr(Schema.String),
  /** `git diff --binary` of every tracked change against `baseCommit`. Empty when clean. */
  patch: Schema.String,
  untrackedFiles: Schema.Array(WipSyncUntrackedFile),
});
export type WipSyncSnapshot = typeof WipSyncSnapshot.Type;

/** A checkout of `projectId`: its root when `workspacePath` is omitted, else one of its worktrees. */
export const WipSyncWorkspaceInput = Schema.Struct({
  projectId: ProjectId,
  workspacePath: Schema.optional(TrimmedNonEmptyString),
});
export type WipSyncWorkspaceInput = typeof WipSyncWorkspaceInput.Type;

export const WipSyncExportBranchDiffInput = Schema.Struct({
  projectId: ProjectId,
  workspacePath: Schema.optional(TrimmedNonEmptyString),
  /** Defaults to the base recorded when `applyToWorktree` created the branch. */
  baseCommit: Schema.optional(TrimmedNonEmptyString),
});
export type WipSyncExportBranchDiffInput = typeof WipSyncExportBranchDiffInput.Type;

export const WipSyncApplyToWorktreeInput = Schema.Struct({
  projectId: ProjectId,
  baseCommit: TrimmedNonEmptyString,
  branchName: TrimmedNonEmptyString,
  patch: Schema.String,
  untrackedFiles: Schema.Array(WipSyncUntrackedFile),
});
export type WipSyncApplyToWorktreeInput = typeof WipSyncApplyToWorktreeInput.Type;

export const WipSyncApplyToWorktreeResult = Schema.Struct({
  worktreePath: Schema.String,
  branch: Schema.String,
  baseCommit: Schema.String,
  appliedFilesCount: Schema.Number,
});
export type WipSyncApplyToWorktreeResult = typeof WipSyncApplyToWorktreeResult.Type;

export const WipSyncApplyPatchInput = Schema.Struct({
  projectId: ProjectId,
  workspacePath: Schema.optional(TrimmedNonEmptyString),
  patch: Schema.String,
  untrackedFiles: Schema.Array(WipSyncUntrackedFile),
});
export type WipSyncApplyPatchInput = typeof WipSyncApplyPatchInput.Type;

export const WipSyncApplyPatchResult = Schema.Struct({
  workspacePath: Schema.String,
  appliedFilesCount: Schema.Number,
});
export type WipSyncApplyPatchResult = typeof WipSyncApplyPatchResult.Type;

const WipSyncRpcError = Schema.Union([WipSyncError, EnvironmentAuthorizationError]);

export const WipSyncRpcGroup = RpcGroup.make(
  Rpc.make(WIP_SYNC_WS_METHODS.export, {
    payload: WipSyncWorkspaceInput,
    success: WipSyncSnapshot,
    error: WipSyncRpcError,
  }),
  Rpc.make(WIP_SYNC_WS_METHODS.exportBranchDiff, {
    payload: WipSyncExportBranchDiffInput,
    success: WipSyncSnapshot,
    error: WipSyncRpcError,
  }),
  Rpc.make(WIP_SYNC_WS_METHODS.applyToWorktree, {
    payload: WipSyncApplyToWorktreeInput,
    success: WipSyncApplyToWorktreeResult,
    error: WipSyncRpcError,
  }),
  Rpc.make(WIP_SYNC_WS_METHODS.applyPatch, {
    payload: WipSyncApplyPatchInput,
    success: WipSyncApplyPatchResult,
    error: WipSyncRpcError,
  }),
);
