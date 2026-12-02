import { describe, expect, it } from "@effect/vitest";
import * as Schema from "effect/Schema";

import { EnvironmentId, ProjectId } from "./baseSchemas.ts";
import {
  findOffloadProfile,
  OFFLOAD_WORKTREE_STRATEGY,
  resolveOffloadLaunchTarget,
  type OffloadProjectProfile,
} from "./forkOffload.ts";
import { DEFAULT_SERVER_SETTINGS, ServerSettings, ServerSettingsPatch } from "./settings.ts";

const wsl = EnvironmentId.make("env-wsl");
const remoteProject = ProjectId.make("project-work");
const decodeSettings = Schema.decodeSync(ServerSettings);
const decodePatch = Schema.decodeSync(ServerSettingsPatch);

describe("project offload settings", () => {
  it("decodes to empty defaults when absent or partial", () => {
    expect(DEFAULT_SERVER_SETTINGS.projectOffload).toEqual({
      protectedPaths: [],
      projectProfiles: [],
    });
    expect(decodeSettings({ projectOffload: { protectedPaths: ["/a"] } }).projectOffload).toEqual({
      protectedPaths: ["/a"],
      projectProfiles: [],
    });
  });

  it("accepts a patch replacing either list", () => {
    expect(
      decodePatch({
        projectOffload: { projectProfiles: [{ projectKey: "p1", defaultWorktree: false }] },
      }).projectOffload,
    ).toEqual({ projectProfiles: [{ projectKey: "p1", defaultWorktree: false }] });
  });
});

describe("findOffloadProfile", () => {
  const byRepo: OffloadProjectProfile = { projectKey: "github.com/owner/repo" };
  const byId: OffloadProjectProfile = { projectKey: " project-1 " };

  it("prefers a projectId match over a repository match", () => {
    expect(
      findOffloadProfile([byRepo, byId], {
        id: "project-1",
        repositoryCanonicalKey: "github.com/owner/repo",
      }),
    ).toBe(byId);
  });

  it("falls back to the repository's canonical key", () => {
    expect(
      findOffloadProfile([byRepo], {
        id: "other",
        repositoryCanonicalKey: "github.com/owner/repo",
      }),
    ).toBe(byRepo);
  });

  it("finds nothing for an unrelated project", () => {
    expect(findOffloadProfile([byRepo, byId], { id: "other", repositoryCanonicalKey: null })).toBe(
      undefined,
    );
  });
});

describe("resolveOffloadLaunchTarget", () => {
  it("launches a worktree from origin/main by default", () => {
    expect(
      resolveOffloadLaunchTarget({
        projectKey: "p",
        preferredEnvironmentId: wsl,
        remoteProjectId: remoteProject,
      }),
    ).toEqual({
      environmentId: wsl,
      projectId: remoteProject,
      workspaceStrategy: { type: "worktree", baseRef: "origin/main", startFromOrigin: true },
    });
    expect(OFFLOAD_WORKTREE_STRATEGY.startFromOrigin).toBe(true);
  });

  it("uses the remote checkout itself when defaultWorktree is false", () => {
    expect(
      resolveOffloadLaunchTarget({
        projectKey: "p",
        preferredEnvironmentId: wsl,
        remoteProjectId: remoteProject,
        defaultWorktree: false,
      }),
    ).toEqual({ environmentId: wsl, projectId: remoteProject });
  });

  it("needs both an environment and a remote project", () => {
    expect(resolveOffloadLaunchTarget(undefined)).toBe(null);
    expect(resolveOffloadLaunchTarget({ projectKey: "p", preferredEnvironmentId: wsl })).toBe(null);
    expect(resolveOffloadLaunchTarget({ projectKey: "p", remoteProjectId: remoteProject })).toBe(
      null,
    );
  });
});
