import {
  deriveLogicalProjectKeyFromSettings,
  type ProjectGroupingSettings,
} from "@t3tools/client-runtime/state/project-grouping";
import type {
  EnvironmentProject,
  EnvironmentThreadShell,
} from "@t3tools/client-runtime/state/shell";
import type { EnvironmentId, ProjectId, ThreadId, WipSyncError } from "@t3tools/contracts";

export interface WipSyncTarget {
  readonly environmentId: EnvironmentId;
  readonly projectId: ProjectId;
  readonly label: string;
}

export interface WipSyncPullCandidate {
  readonly environmentId: EnvironmentId;
  readonly projectId: ProjectId;
  readonly threadId: ThreadId;
  readonly title: string;
  readonly worktreePath: string;
  readonly branch: string | null;
  readonly label: string;
}

// Patches are relative to the same folder of the same repository, whatever the sidebar groups.
const SAME_REPOSITORY_PATH: ProjectGroupingSettings = {
  sidebarProjectGroupingMode: "repository_path",
  sidebarProjectGroupingOverrides: {},
};

/** The same project on other environments, and their settled worktree threads to pull from. */
export function selectWipSyncPeers(input: {
  readonly projects: ReadonlyArray<EnvironmentProject>;
  readonly threads: ReadonlyArray<EnvironmentThreadShell>;
  readonly environmentId: EnvironmentId;
  readonly projectId: ProjectId;
  readonly resolveLabel: (environmentId: EnvironmentId) => string | null;
}): { readonly targets: WipSyncTarget[]; readonly pullCandidates: WipSyncPullCandidate[] } {
  const source = input.projects.find(
    (project) => project.environmentId === input.environmentId && project.id === input.projectId,
  );
  if (!source || source.isScratch) return { targets: [], pullCandidates: [] };
  const key = deriveLogicalProjectKeyFromSettings(source, SAME_REPOSITORY_PATH);
  const label = (environmentId: EnvironmentId) => input.resolveLabel(environmentId) ?? "Remote";
  const targets = input.projects
    .filter(
      (project) =>
        project.environmentId !== input.environmentId &&
        !project.isScratch &&
        deriveLogicalProjectKeyFromSettings(project, SAME_REPOSITORY_PATH) === key,
    )
    .map((project) => ({
      environmentId: project.environmentId,
      projectId: project.id,
      label: label(project.environmentId),
    }));
  const peerProjects = new Set(
    targets.map((target) => `${target.environmentId}\0${target.projectId}`),
  );
  const pullCandidates = input.threads.flatMap((thread) => {
    if (!peerProjects.has(`${thread.environmentId}\0${thread.projectId}`)) return [];
    if (thread.worktreePath === null || thread.archivedAt !== null) return [];
    if (thread.latestRun !== null && thread.latestRun.completedAt === null) return [];
    return [
      {
        environmentId: thread.environmentId,
        projectId: thread.projectId,
        threadId: thread.id,
        title: thread.title,
        worktreePath: thread.worktreePath,
        branch: thread.branch,
        label: label(thread.environmentId),
      },
    ];
  });
  return { targets, pullCandidates };
}

export function makeOffloadBranchName(now: Date, sourceBranch: string | null): string {
  const stamp = now.toISOString().slice(0, 16).replace(/[-:T]/g, "");
  const stem = (sourceBranch ?? "wip").replace(/[^A-Za-z0-9._/-]/g, "-").replace(/\/+$/, "");
  return `${stem}-offload-${stamp}`;
}

export function describeWipSyncFailure(error: unknown): string {
  if (typeof error === "object" && error !== null && "_tag" in error) {
    if (error._tag === "WipSyncError") {
      const failure = error as WipSyncError;
      const paths =
        failure.paths && failure.paths.length > 0 ? ` (${failure.paths.join(", ")})` : "";
      return `${failure.message}${paths}`;
    }
  }
  return error instanceof Error ? error.message : "The transfer failed.";
}
