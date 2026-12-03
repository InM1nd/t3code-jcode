import type {
  EnvironmentProject,
  EnvironmentThreadShell,
} from "@t3tools/client-runtime/state/shell";
import { EnvironmentId, ProjectId, ThreadId } from "@t3tools/contracts";
import { describe, expect, it } from "vite-plus/test";

import { describeWipSyncFailure, makeOffloadBranchName, selectWipSyncPeers } from "./wipSync";

const laptop = EnvironmentId.make("laptop");
const vps = EnvironmentId.make("vps");
const other = EnvironmentId.make("other");

const project = (
  environmentId: EnvironmentId,
  id: string,
  workspaceRoot: string,
  canonicalKey: string,
) =>
  ({
    environmentId,
    id: ProjectId.make(id),
    workspaceRoot,
    repositoryIdentity: { canonicalKey, rootPath: workspaceRoot },
  }) as unknown as EnvironmentProject;

const thread = (
  environmentId: EnvironmentId,
  projectId: string,
  id: string,
  overrides: Partial<EnvironmentThreadShell>,
) =>
  ({
    environmentId,
    projectId: ProjectId.make(projectId),
    id: ThreadId.make(id),
    title: `Thread ${id}`,
    worktreePath: `/w/${id}`,
    branch: `b/${id}`,
    archivedAt: null,
    latestRun: { completedAt: "2026-12-01T00:00:00.000Z" },
    ...overrides,
  }) as unknown as EnvironmentThreadShell;

const projects = [
  project(laptop, "p-local", "/Users/me/app", "github.com/me/app"),
  project(vps, "p-vps", "/home/me/app", "github.com/me/app"),
  project(other, "p-unrelated", "/srv/other", "github.com/me/other"),
];
const labels = new Map([
  [laptop, "Laptop"],
  [vps, "VPS"],
]);

describe("WIP sync peers", () => {
  it("offers the same repository on other environments and their settled worktree threads", () => {
    const peers = selectWipSyncPeers({
      projects,
      threads: [
        thread(vps, "p-vps", "done", {}),
        thread(vps, "p-vps", "running", {
          latestRun: { completedAt: null } as EnvironmentThreadShell["latestRun"],
        }),
        thread(vps, "p-vps", "no-worktree", { worktreePath: null }),
        thread(vps, "p-vps", "archived", { archivedAt: "2026-12-01T00:00:00.000Z" }),
        thread(other, "p-unrelated", "elsewhere", {}),
        thread(laptop, "p-local", "own", {}),
      ],
      environmentId: laptop,
      projectId: ProjectId.make("p-local"),
      resolveLabel: (id) => labels.get(id) ?? null,
    });
    expect(peers.targets).toEqual([
      { environmentId: vps, projectId: ProjectId.make("p-vps"), label: "VPS" },
    ]);
    expect(peers.pullCandidates.map((candidate) => candidate.threadId)).toEqual([
      ThreadId.make("done"),
    ]);
  });

  it("offers nothing for a project that lives on one environment", () => {
    const peers = selectWipSyncPeers({
      projects,
      threads: [],
      environmentId: other,
      projectId: ProjectId.make("p-unrelated"),
      resolveLabel: () => null,
    });
    expect(peers).toEqual({ targets: [], pullCandidates: [] });
  });
});

describe("WIP sync copy", () => {
  it("names offload branches after the source branch and the minute", () => {
    const now = new Date("2026-12-03T09:41:30.000Z");
    expect(makeOffloadBranchName(now, "feat/login")).toBe("feat/login-offload-202612030941");
    expect(makeOffloadBranchName(now, null)).toBe("wip-offload-202612030941");
  });

  it("explains a structured failure with the paths it names", () => {
    expect(
      describeWipSyncFailure({ _tag: "WipSyncError", message: "Files exist.", paths: ["a", "b"] }),
    ).toBe("Files exist. (a, b)");
    expect(describeWipSyncFailure(new Error("socket closed"))).toBe("socket closed");
  });
});
