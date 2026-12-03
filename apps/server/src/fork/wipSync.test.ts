// @effect-diagnostics nodeBuiltinImport:off -- Synchronous git and file fixtures keep each case readable.
import * as NodeChildProcess from "node:child_process";
import * as NodeFS from "node:fs";
import * as NodeOS from "node:os";
import * as NodePath from "node:path";

import { assert, it } from "@effect/vitest";
import * as NodeCrypto from "@effect/platform-node/NodeCrypto";
import * as NodeServices from "@effect/platform-node/NodeServices";
import { ProjectId, type WipSyncSnapshot } from "@t3tools/contracts";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";

import * as ServerConfig from "../config.ts";
import * as ServerSettings from "../serverSettings.ts";
import * as GitVcsDriver from "../vcs/GitVcsDriver.ts";
import * as VcsProcess from "../vcs/VcsProcess.ts";
import * as WipSync from "./wipSync.ts";

const git = (cwd: string, ...args: ReadonlyArray<string>) =>
  NodeChildProcess.execFileSync(
    "git",
    ["-c", "user.name=Test", "-c", "user.email=test@example.com", "-C", cwd, ...args],
    { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] },
  ).trim();

const write = (root: string, relative: string, contents: string) => {
  const target = NodePath.join(root, relative);
  NodeFS.mkdirSync(NodePath.dirname(target), { recursive: true });
  NodeFS.writeFileSync(target, contents);
};
const read = (root: string, relative: string) =>
  NodeFS.readFileSync(NodePath.join(root, relative), "utf8");

const SOURCE = ProjectId.make("project:source");
const TARGET = ProjectId.make("project:target");
const LOCAL = ProjectId.make("project:local");
const UNRELATED = ProjectId.make("project:unrelated");

interface Fixture {
  readonly base: string;
  readonly source: string;
  readonly target: string;
  readonly local: string;
  readonly unrelated: string;
  readonly baseCommit: string;
}

const makeFixture = (): Fixture => {
  const base = NodeFS.mkdtempSync(NodePath.join(NodeOS.tmpdir(), "t3-wip-sync-"));
  const source = NodePath.join(base, "source");
  NodeFS.mkdirSync(source);
  git(source, "init", "--quiet", "--initial-branch=main");
  write(source, "a.txt", "alpha\n");
  write(source, "b.txt", "bravo\n");
  write(source, ".gitignore", "ignored.log\n");
  git(source, "add", ".");
  git(source, "commit", "--quiet", "-m", "base");
  const baseCommit = git(source, "rev-parse", "HEAD");
  const target = NodePath.join(base, "target");
  const local = NodePath.join(base, "local");
  git(base, "clone", "--quiet", source, target);
  git(base, "clone", "--quiet", source, local);
  const unrelated = NodePath.join(base, "unrelated");
  NodeFS.mkdirSync(unrelated);
  git(unrelated, "init", "--quiet", "--initial-branch=main");
  write(unrelated, "z.txt", "zulu\n");
  git(unrelated, "add", ".");
  git(unrelated, "commit", "--quiet", "-m", "other");
  return { base, source, target, local, unrelated, baseCommit };
};

const withWipSync = <A, E>(
  body: (wip: WipSync.WipSync["Service"], fixture: Fixture) => Effect.Effect<A, E>,
) => {
  const fixture = makeFixture();
  const roots = new Map<string, string>([
    [SOURCE, fixture.source],
    [TARGET, fixture.target],
    [LOCAL, fixture.local],
    [UNRELATED, fixture.unrelated],
  ]);
  return Effect.gen(function* () {
    const wip = yield* WipSync.make((projectId) => Effect.succeed(roots.get(projectId) ?? null));
    return yield* body(wip, fixture);
  }).pipe(
    Effect.provide(
      GitVcsDriver.layer.pipe(
        Layer.provide(VcsProcess.layer),
        Layer.provideMerge(ServerSettings.layerTest()),
        Layer.provideMerge(ServerConfig.layerTest(fixture.base, fixture.base)),
        Layer.provideMerge(Layer.mergeAll(NodeServices.layer, NodeCrypto.layer)),
      ),
    ),
    Effect.ensuring(
      Effect.sync(() => NodeFS.rmSync(fixture.base, { recursive: true, force: true })),
    ),
  );
};

/** Unstaged edit, staged edit, staged new file, untracked file, and an ignored file. */
const dirtySource = (source: string) => {
  write(source, "a.txt", "alpha changed\n");
  write(source, "b.txt", "bravo staged\n");
  write(source, "c.txt", "charlie new\n");
  git(source, "add", "b.txt", "c.txt");
  write(source, "notes/d.txt", "delta untracked\n");
  write(source, "ignored.log", "noise\n");
};

it.effect("exports staged, unstaged, and untracked work against HEAD", () =>
  withWipSync((wip, fixture) =>
    Effect.gen(function* () {
      dirtySource(fixture.source);
      const snapshot = yield* wip.exportWip({ projectId: SOURCE });
      assert.equal(snapshot.baseCommit, fixture.baseCommit);
      assert.equal(snapshot.branch, "main");
      assert.include(snapshot.patch, "diff --git a/a.txt b/a.txt");
      assert.include(snapshot.patch, "diff --git a/b.txt b/b.txt");
      assert.include(snapshot.patch, "diff --git a/c.txt b/c.txt");
      assert.deepEqual(
        snapshot.untrackedFiles.map((file) => file.path),
        ["notes/d.txt"],
      );
      assert.equal(
        Buffer.from(snapshot.untrackedFiles[0]!.contentBase64, "base64").toString(),
        "delta untracked\n",
      );
    }),
  ),
);

it.effect("refuses a workspace path that isn't a checkout of the project", () =>
  withWipSync((wip, fixture) =>
    Effect.gen(function* () {
      const failure = yield* Effect.flip(
        wip.exportWip({ projectId: SOURCE, workspacePath: fixture.target }),
      );
      assert.equal(failure.code, "workspace-not-registered");
    }),
  ),
);

it.effect("applies the snapshot into a fresh worktree at the base commit", () =>
  withWipSync((wip, fixture) =>
    Effect.gen(function* () {
      dirtySource(fixture.source);
      const snapshot = yield* wip.exportWip({ projectId: SOURCE });
      const result = yield* wip.applyToWorktree({
        projectId: TARGET,
        baseCommit: snapshot.baseCommit,
        branchName: "wip/offload",
        patch: snapshot.patch,
        untrackedFiles: snapshot.untrackedFiles,
      });
      assert.equal(result.branch, "wip/offload");
      assert.equal(result.baseCommit, fixture.baseCommit);
      assert.equal(result.appliedFilesCount, 4);
      assert.equal(git(result.worktreePath, "rev-parse", "HEAD"), fixture.baseCommit);
      assert.equal(git(result.worktreePath, "branch", "--show-current"), "wip/offload");
      assert.equal(read(result.worktreePath, "a.txt"), "alpha changed\n");
      assert.equal(read(result.worktreePath, "b.txt"), "bravo staged\n");
      assert.equal(read(result.worktreePath, "c.txt"), "charlie new\n");
      assert.equal(read(result.worktreePath, "notes/d.txt"), "delta untracked\n");
      assert.isFalse(NodeFS.existsSync(NodePath.join(result.worktreePath, "ignored.log")));
      // The target's own checkout is untouched.
      assert.equal(git(fixture.target, "status", "--porcelain"), "");
    }),
  ),
);

it.effect("names the missing base commit when the target can't find it", () =>
  withWipSync((wip, fixture) =>
    Effect.gen(function* () {
      const failure = yield* Effect.flip(
        wip.applyToWorktree({
          projectId: UNRELATED,
          baseCommit: fixture.baseCommit,
          branchName: "wip/missing",
          patch: "",
          untrackedFiles: [],
        }),
      );
      assert.equal(failure.code, "missing-base-commit");
      assert.equal(failure.baseCommit, fixture.baseCommit);
      assert.include(failure.message, fixture.baseCommit);
      assert.equal(git(fixture.unrelated, "branch", "--list", "wip/missing"), "");
    }),
  ),
);

it.effect("rejects untracked paths that escape the checkout", () =>
  withWipSync((wip, fixture) =>
    Effect.gen(function* () {
      for (const path of ["../escape.txt", "/etc/escape", "a/../../escape", ".git/hooks/x"]) {
        const failure = yield* Effect.flip(
          wip.applyToWorktree({
            projectId: TARGET,
            baseCommit: fixture.baseCommit,
            branchName: "wip/traversal",
            patch: "",
            untrackedFiles: [{ path, contentBase64: Buffer.from("x").toString("base64") }],
          }),
        );
        assert.equal(failure.code, "invalid-path", path);
      }
      assert.isFalse(NodeFS.existsSync(NodePath.join(fixture.base, "escape.txt")));
      assert.equal(git(fixture.target, "branch", "--list", "wip/traversal"), "");
    }),
  ),
);

it.effect("removes the new worktree and branch when the patch doesn't apply", () =>
  withWipSync((wip, fixture) =>
    Effect.gen(function* () {
      write(fixture.source, "a.txt", "alpha changed\n");
      const snapshot = yield* wip.exportWip({ projectId: SOURCE });
      const broken = snapshot.patch.replace("-alpha", "-something else");
      const failure = yield* Effect.flip(
        wip.applyToWorktree({
          projectId: TARGET,
          baseCommit: snapshot.baseCommit,
          branchName: "wip/broken",
          patch: broken,
          untrackedFiles: [],
        }),
      );
      assert.equal(failure.code, "conflict");
      assert.equal(git(fixture.target, "branch", "--list", "wip/broken"), "");
      assert.notInclude(git(fixture.target, "worktree", "list"), "wip-broken");
    }),
  ),
);

const offloadAndWork = (wip: WipSync.WipSync["Service"], fixture: Fixture) =>
  Effect.gen(function* () {
    write(fixture.source, "a.txt", "alpha changed\n");
    const snapshot = yield* wip.exportWip({ projectId: SOURCE });
    const created = yield* wip.applyToWorktree({
      projectId: TARGET,
      baseCommit: snapshot.baseCommit,
      branchName: "wip/remote",
      patch: snapshot.patch,
      untrackedFiles: snapshot.untrackedFiles,
    });
    // The remote agent commits some work and leaves some uncommitted.
    git(created.worktreePath, "commit", "--quiet", "-am", "remote work");
    write(created.worktreePath, "b.txt", "bravo remote\n");
    write(created.worktreePath, "e.txt", "echo remote\n");
    const result = yield* wip.exportBranchDiff({
      projectId: TARGET,
      workspacePath: created.worktreePath,
    });
    return result satisfies WipSyncSnapshot;
  });

it.effect("pulls committed and uncommitted remote work back onto a local checkout", () =>
  withWipSync((wip, fixture) =>
    Effect.gen(function* () {
      const result = yield* offloadAndWork(wip, fixture);
      assert.equal(result.baseCommit, fixture.baseCommit);
      const applied = yield* wip.applyPatch({
        projectId: LOCAL,
        patch: result.patch,
        untrackedFiles: result.untrackedFiles,
      });
      assert.equal(applied.appliedFilesCount, 3);
      assert.equal(read(fixture.local, "a.txt"), "alpha changed\n");
      assert.equal(read(fixture.local, "b.txt"), "bravo remote\n");
      assert.equal(read(fixture.local, "e.txt"), "echo remote\n");
    }),
  ),
);

it.effect("refuses a conflicting dirty tree without changing any file", () =>
  withWipSync((wip, fixture) =>
    Effect.gen(function* () {
      const result = yield* offloadAndWork(wip, fixture);
      write(fixture.local, "a.txt", "alpha local edit\n");
      const failure = yield* Effect.flip(
        wip.applyPatch({
          projectId: LOCAL,
          patch: result.patch,
          untrackedFiles: result.untrackedFiles,
        }),
      );
      assert.equal(failure.code, "conflict");
      assert.equal(read(fixture.local, "a.txt"), "alpha local edit\n");
      assert.equal(read(fixture.local, "b.txt"), "bravo\n");
      assert.isFalse(NodeFS.existsSync(NodePath.join(fixture.local, "e.txt")));
    }),
  ),
);

it.effect("refuses an incoming file that already exists locally without changing any file", () =>
  withWipSync((wip, fixture) =>
    Effect.gen(function* () {
      const result = yield* offloadAndWork(wip, fixture);
      write(fixture.local, "e.txt", "local echo\n");
      const failure = yield* Effect.flip(
        wip.applyPatch({
          projectId: LOCAL,
          patch: result.patch,
          untrackedFiles: result.untrackedFiles,
        }),
      );
      assert.equal(failure.code, "conflict");
      assert.deepEqual(failure.paths, ["e.txt"]);
      assert.equal(read(fixture.local, "a.txt"), "alpha\n");
      assert.equal(read(fixture.local, "e.txt"), "local echo\n");
    }),
  ),
);

it.effect("refuses to export a symlink", () =>
  withWipSync((wip, fixture) =>
    Effect.gen(function* () {
      NodeFS.symlinkSync("/etc/hostname", NodePath.join(fixture.source, "link"));
      const failure = yield* Effect.flip(wip.exportWip({ projectId: SOURCE }));
      assert.equal(failure.code, "unsupported-file");
      assert.deepEqual(failure.paths, ["link"]);
    }),
  ),
);
