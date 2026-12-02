// @effect-diagnostics nodeBuiltinImport:off - pure path matching shared by the guard and its tests.
/**
 * Fork: agents may not start work in a checkout this environment protects, such as the
 * checkout a live service runs from. New worktrees of that repository stay allowed.
 */
import * as NodePath from "node:path";

import {
  describeOffloadLaunch,
  findOffloadProfile,
  OFFLOAD_WORKTREE_STRATEGY,
  OrchestratorMcpFailure,
  resolveOffloadLaunchTarget,
  type OrchestrationV2ThreadLaunchWorkspaceStrategy,
  type ProjectOffloadSettings,
} from "@t3tools/contracts";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";

import * as ServerSettings from "../serverSettings.ts";

type PathApi = Pick<typeof NodePath, "resolve" | "sep">;

/** The protected path that contains `target`, matching whole path segments only. */
export function findProtectedPath(
  protectedPaths: ReadonlyArray<string>,
  target: string,
  path: PathApi = NodePath,
): string | undefined {
  const resolvedTarget = path.resolve(target);
  return protectedPaths.find((entry) => {
    if (entry.trim() === "") return false;
    const root = path.resolve(entry.trim());
    if (resolvedTarget === root) return true;
    const prefix = root.endsWith(path.sep) ? root : `${root}${path.sep}`;
    return resolvedTarget.startsWith(prefix);
  });
}

/** Where a launch would run: a new worktree is its own folder, so only root and existing ones count. */
export function launchWorkingDirectory(
  workspaceRoot: string,
  strategy: OrchestrationV2ThreadLaunchWorkspaceStrategy | undefined,
): string | undefined {
  if (strategy === undefined || strategy.type === "root") return workspaceRoot;
  if (strategy.type === "existing_worktree") return strategy.worktreePath;
  return undefined;
}

export interface ProtectedLaunchProject {
  readonly id: string;
  readonly workspaceRoot: string;
  readonly repositoryIdentity?: { readonly canonicalKey: string } | null | undefined;
}

export function protectedLaunchMessage(
  protectedPath: string,
  project: ProtectedLaunchProject,
  settings: ProjectOffloadSettings,
): string {
  const profile = findOffloadProfile(settings.projectProfiles, {
    id: project.id,
    repositoryCanonicalKey: project.repositoryIdentity?.canonicalKey,
  });
  const target = resolveOffloadLaunchTarget(profile);
  const checkout =
    profile?.remoteWorkspaceRoot?.trim() || profile?.remoteProjectId
      ? ` The configured work checkout is ${[
          profile.remoteWorkspaceRoot?.trim(),
          profile.remoteProjectId && `projectId ${profile.remoteProjectId}`,
        ]
          .filter(Boolean)
          .join(", ")}.`
      : "";
  return [
    `${protectedPath} is a protected checkout on this environment, so agents cannot start work in it. No thread was created.`,
    `Launch with workspaceStrategy ${JSON.stringify(OFFLOAD_WORKTREE_STRATEGY)} to work in a new worktree instead.${checkout}`,
    ...(target === null ? [] : [`This project offloads to ${describeOffloadLaunch(target)}.`]),
  ].join(" ");
}

const realPathOr = (fs: FileSystem.FileSystem, value: string) =>
  fs.realPath(value).pipe(Effect.orElseSucceed(() => value));

/** Fails a launch whose working directory sits inside a protected checkout. */
export const guardThreadLaunch = Effect.fn("ProtectedPaths.guardThreadLaunch")(function* (
  project: ProtectedLaunchProject,
  strategy: OrchestrationV2ThreadLaunchWorkspaceStrategy | undefined,
) {
  const cwd = launchWorkingDirectory(project.workspaceRoot, strategy);
  if (cwd === undefined) return;
  const settings = yield* ServerSettings.ServerSettingsService.pipe(
    Effect.flatMap((service) => service.getSettings),
    Effect.map((loaded) => loaded.projectOffload),
    Effect.orElseSucceed(() => undefined),
  );
  if (settings === undefined || settings.protectedPaths.length === 0) return;
  const fs = yield* FileSystem.FileSystem;
  // A symlinked checkout is protected under either spelling.
  const realProtected = yield* Effect.forEach(settings.protectedPaths, (entry) =>
    entry.trim() === "" ? Effect.succeed(entry) : realPathOr(fs, entry.trim()),
  );
  const realCwd = yield* realPathOr(fs, cwd);
  const index = [cwd, realCwd]
    .map((candidate) => {
      const byWritten = findProtectedPath(settings.protectedPaths, candidate);
      if (byWritten !== undefined) return settings.protectedPaths.indexOf(byWritten);
      const byReal = findProtectedPath(realProtected, candidate);
      return byReal === undefined ? -1 : realProtected.indexOf(byReal);
    })
    .find((found) => found >= 0);
  if (index === undefined) return;
  return yield* new OrchestratorMcpFailure({
    code: "capability_denied",
    message: protectedLaunchMessage(settings.protectedPaths[index]!.trim(), project, settings),
  });
});
