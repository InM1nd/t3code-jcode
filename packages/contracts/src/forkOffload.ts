import * as Effect from "effect/Effect";
import * as Schema from "effect/Schema";

import { EnvironmentId, ProjectId } from "./baseSchemas.ts";

// Fork: where a project's isolated work runs, and which checkouts on this environment
// agents must not launch into. Enforced in apps/server/src/fork/protectedPaths.ts.

export const OffloadProjectProfile = Schema.Struct({
  /** A projectId on this environment, or a repository's canonical key (e.g. github.com/owner/repo). */
  projectKey: Schema.String,
  preferredEnvironmentId: Schema.optionalKey(EnvironmentId),
  remoteProjectId: Schema.optionalKey(ProjectId),
  remoteWorkspaceRoot: Schema.optionalKey(Schema.String),
  /** Omitted means true: an offloaded task gets its own worktree from origin/main. */
  defaultWorktree: Schema.optionalKey(Schema.Boolean),
});
export type OffloadProjectProfile = typeof OffloadProjectProfile.Type;

// Arrays, not records: settings patches deep-merge records, so a removed entry would survive.
export const ProjectOffloadSettings = Schema.Struct({
  protectedPaths: Schema.Array(Schema.String).pipe(
    Schema.withDecodingDefaultKey(Effect.succeed([])),
  ),
  projectProfiles: Schema.Array(OffloadProjectProfile).pipe(
    Schema.withDecodingDefaultKey(Effect.succeed([])),
  ),
});
export type ProjectOffloadSettings = typeof ProjectOffloadSettings.Type;

export const ProjectOffloadSettingsPatch = Schema.Struct({
  protectedPaths: Schema.optionalKey(Schema.Array(Schema.String)),
  projectProfiles: Schema.optionalKey(Schema.Array(OffloadProjectProfile)),
});

export const OFFLOAD_WORKTREE_STRATEGY = {
  type: "worktree",
  baseRef: "origin/main",
  startFromOrigin: true,
} as const;

export interface OffloadProjectRef {
  readonly id: string;
  readonly repositoryCanonicalKey?: string | null | undefined;
}

/** A profile naming the projectId wins over one naming the project's repository. */
export function findOffloadProfile(
  profiles: ReadonlyArray<OffloadProjectProfile>,
  project: OffloadProjectRef,
): OffloadProjectProfile | undefined {
  const key = (profile: OffloadProjectProfile) => profile.projectKey.trim();
  const repoKey = project.repositoryCanonicalKey?.trim();
  return (
    profiles.find((profile) => key(profile) === project.id) ??
    (repoKey ? profiles.find((profile) => key(profile) === repoKey) : undefined)
  );
}

export interface OffloadLaunchTarget {
  readonly environmentId: EnvironmentId;
  readonly projectId: ProjectId;
  readonly workspaceStrategy?: typeof OFFLOAD_WORKTREE_STRATEGY;
}

/** The `t3_thread_launch` target for an isolated task, or null when the profile names no remote project. */
export function resolveOffloadLaunchTarget(
  profile: OffloadProjectProfile | undefined,
): OffloadLaunchTarget | null {
  if (profile?.preferredEnvironmentId === undefined || profile.remoteProjectId === undefined) {
    return null;
  }
  return {
    environmentId: profile.preferredEnvironmentId,
    projectId: profile.remoteProjectId,
    ...(profile.defaultWorktree === false ? {} : { workspaceStrategy: OFFLOAD_WORKTREE_STRATEGY }),
  };
}

export function describeOffloadLaunch(target: OffloadLaunchTarget): string {
  return `t3_thread_launch ${JSON.stringify(target)}`;
}
