// @effect-diagnostics nodeBuiltinImport:off - exercises the POSIX matcher on every host.
import * as NodePath from "node:path";

import * as NodeServices from "@effect/platform-node/NodeServices";
import { describe, expect, it } from "@effect/vitest";
import * as Cause from "effect/Cause";
import * as Effect from "effect/Effect";
import * as Exit from "effect/Exit";
import * as Layer from "effect/Layer";

import * as ServerSettings from "../serverSettings.ts";
import {
  findProtectedPath,
  guardThreadLaunch,
  launchWorkingDirectory,
  protectedLaunchMessage,
} from "./protectedPaths.ts";

const posix = NodePath.posix;
const live = "/home/u/code/t3code-jcode";

describe("findProtectedPath", () => {
  it("matches the protected checkout itself", () => {
    expect(findProtectedPath([live], live, posix)).toBe(live);
    expect(findProtectedPath([`${live}/`], live, posix)).toBe(`${live}/`);
  });

  it("matches folders nested inside it", () => {
    expect(findProtectedPath([live], `${live}/apps/server`, posix)).toBe(live);
    expect(findProtectedPath([live], `${live}/apps/../packages`, posix)).toBe(live);
  });

  it("does not match a sibling that shares the prefix", () => {
    expect(findProtectedPath([live], "/home/u/code/t3code-jcode-work", posix)).toBe(undefined);
    expect(findProtectedPath([live], "/home/u/code/t3code-jcode-work/apps", posix)).toBe(undefined);
    expect(findProtectedPath([live], "/home/u/code", posix)).toBe(undefined);
  });

  it("ignores blank entries", () => {
    expect(findProtectedPath(["", "  "], "/anything", posix)).toBe(undefined);
  });
});

describe("launchWorkingDirectory", () => {
  it("runs root and existing-worktree launches in their folder, new worktrees elsewhere", () => {
    expect(launchWorkingDirectory(live, undefined)).toBe(live);
    expect(launchWorkingDirectory(live, { type: "root" })).toBe(live);
    expect(launchWorkingDirectory(live, { type: "existing_worktree", worktreePath: "/wt/a" })).toBe(
      "/wt/a",
    );
    expect(
      launchWorkingDirectory(live, { type: "worktree", baseRef: "origin/main" } as never),
    ).toBe(undefined);
  });
});

describe("protectedLaunchMessage", () => {
  const project = {
    id: "project-live",
    workspaceRoot: live,
    repositoryIdentity: { canonicalKey: "github.com/o/t3code-jcode" },
  };

  it("names the path and suggests a worktree", () => {
    const message = protectedLaunchMessage(live, project, {
      protectedPaths: [live],
      projectProfiles: [],
    });
    expect(message).toContain(`${live} is a protected checkout`);
    expect(message).toContain('"type":"worktree","baseRef":"origin/main","startFromOrigin":true');
    expect(message).not.toContain("work checkout");
  });

  it("points at the configured work checkout and offload target", () => {
    const message = protectedLaunchMessage(live, project, {
      protectedPaths: [live],
      projectProfiles: [
        {
          projectKey: "github.com/o/t3code-jcode",
          remoteWorkspaceRoot: "/home/u/code/t3code-jcode-work",
          remoteProjectId: "project-work" as never,
          preferredEnvironmentId: "env-wsl" as never,
        },
      ],
    });
    expect(message).toContain(
      "The configured work checkout is /home/u/code/t3code-jcode-work, projectId project-work.",
    );
    expect(message).toContain('t3_thread_launch {"environmentId":"env-wsl"');
  });
});

describe("guardThreadLaunch", () => {
  const run = (
    protectedPaths: ReadonlyArray<string>,
    strategy: Parameters<typeof guardThreadLaunch>[1],
    workspaceRoot = live,
  ) =>
    guardThreadLaunch({ id: "project-live", workspaceRoot }, strategy).pipe(
      Effect.provide(
        Layer.merge(
          ServerSettings.layerTest({ projectOffload: { protectedPaths } }),
          NodeServices.layer,
        ),
      ),
      Effect.exit,
    );

  it.effect("refuses a root launch into a protected checkout", () =>
    Effect.gen(function* () {
      const exit = yield* run([live], undefined);
      expect(Exit.isFailure(exit)).toBe(true);
      const error = Exit.isFailure(exit) ? Cause.squash(exit.cause) : undefined;
      expect(error).toMatchObject({ code: "capability_denied" });
      expect((error as { message: string }).message).toContain(`${live} is a protected checkout`);
    }),
  );

  it.effect("allows a new worktree and unrelated checkouts", () =>
    Effect.gen(function* () {
      expect(
        Exit.isSuccess(yield* run([live], { type: "worktree", baseRef: "origin/main" } as never)),
      ).toBe(true);
      expect(Exit.isSuccess(yield* run([live], undefined, `${live}-work`))).toBe(true);
      expect(Exit.isSuccess(yield* run([], undefined))).toBe(true);
    }),
  );
});
