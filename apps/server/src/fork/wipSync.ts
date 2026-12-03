/**
 * Exports a checkout's uncommitted work as a patch plus untracked files, and applies such a
 * snapshot to a fresh worktree or onto an existing checkout. Paths come from clients, so every
 * checkout must belong to a registered project and every written file must stay inside it.
 */
import {
  WIP_SYNC_MAX_BYTES,
  WipSyncError,
  type ProjectId,
  type WipSyncApplyPatchInput,
  type WipSyncApplyPatchResult,
  type WipSyncApplyToWorktreeInput,
  type WipSyncApplyToWorktreeResult,
  type WipSyncExportBranchDiffInput,
  type WipSyncSnapshot,
  type WipSyncUntrackedFile,
  type WipSyncWorkspaceInput,
} from "@t3tools/contracts";
import * as Context from "effect/Context";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Layer from "effect/Layer";
import * as Option from "effect/Option";
import * as Path from "effect/Path";

import * as ProjectService from "../project/ProjectService.ts";
import * as ServerSettings from "../serverSettings.ts";
import * as GitVcsDriver from "../vcs/GitVcsDriver.ts";

const COMMIT_SHA = /^[0-9a-f]{40}(?:[0-9a-f]{24})?$/u;
const DIFF_ARGS = [
  "-c",
  "diff.suppressBlankEmpty=false",
  "diff",
  "--binary",
  "--no-color",
  "--no-ext-diff",
  "--no-textconv",
  "--full-index",
  "--src-prefix=a/",
  "--dst-prefix=b/",
] as const;
/** Remembers the base `applyToWorktree` started a branch from, so pulling back needs no input. */
const baseConfigKey = (branch: string) => `branch.${branch}.t3WipBase`;

const fail = (
  code: WipSyncError["code"],
  message: string,
  extra?: { readonly baseCommit?: string; readonly paths?: ReadonlyArray<string> },
) => Effect.fail(new WipSyncError({ code, message, ...extra }));

/** A relative, forward-slash path with no `.`/`..`/`.git` segment, or null. */
function normalizeUntrackedPath(raw: string): string | null {
  if (raw.includes("\0") || raw.includes("\\")) return null;
  if (raw.startsWith("/") || /^[A-Za-z]:/u.test(raw)) return null;
  const segments = raw.split("/");
  for (const segment of segments) {
    if (segment === "" || segment === "." || segment === "..") return null;
    if (segment.toLowerCase() === ".git") return null;
  }
  return segments.join("/");
}

export class WipSync extends Context.Service<
  WipSync,
  {
    readonly exportWip: (
      input: WipSyncWorkspaceInput,
    ) => Effect.Effect<WipSyncSnapshot, WipSyncError>;
    readonly exportBranchDiff: (
      input: WipSyncExportBranchDiffInput,
    ) => Effect.Effect<WipSyncSnapshot, WipSyncError>;
    readonly applyToWorktree: (
      input: WipSyncApplyToWorktreeInput,
    ) => Effect.Effect<WipSyncApplyToWorktreeResult, WipSyncError>;
    readonly applyPatch: (
      input: WipSyncApplyPatchInput,
    ) => Effect.Effect<WipSyncApplyPatchResult, WipSyncError>;
  }
>()("t3/fork/wipSync") {}

export const make = Effect.fn("WipSync.make")(function* (
  resolveProjectRoot: (projectId: ProjectId) => Effect.Effect<string | null>,
) {
  const git = yield* GitVcsDriver.GitVcsDriver;
  const fileSystem = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const serverSettings = yield* ServerSettings.ServerSettingsService;

  const run = (
    operation: string,
    cwd: string,
    args: ReadonlyArray<string>,
    options?: Partial<GitVcsDriver.ExecuteGitInput>,
  ) =>
    git
      .execute({ operation: `WipSync.${operation}`, cwd, args, ...options })
      .pipe(
        Effect.mapError(
          (error) =>
            new WipSyncError({ code: "git-failed", message: error.detail || error.message }),
        ),
      );

  const realPath = (target: string) => fileSystem.realPath(target).pipe(Effect.option);
  const isSymlink = (target: string) =>
    fileSystem.readLink(target).pipe(
      Effect.as(true),
      Effect.orElseSucceed(() => false),
    );
  const exists = (target: string) =>
    fileSystem.exists(target).pipe(Effect.orElseSucceed(() => false));

  const projectRoot = Effect.fn("WipSync.projectRoot")(function* (projectId: ProjectId) {
    const root = yield* resolveProjectRoot(projectId);
    if (root === null) {
      return yield* fail("workspace-not-registered", `Project ${projectId} isn't on this machine.`);
    }
    return root;
  });

  /** Paths in patches and file lists are relative to the top level, even for a sub-folder project. */
  const topLevel = (cwd: string) =>
    run("topLevel", cwd, ["rev-parse", "--show-toplevel"]).pipe(
      Effect.map((result) => result.stdout.trim() || cwd),
    );

  /** The project root, or a worktree Git lists for it, at its top level. Anything else is refused. */
  const resolveWorkspace = (input: {
    readonly projectId: ProjectId;
    readonly workspacePath?: string | undefined;
  }) => Effect.flatMap(resolveRegisteredWorkspace(input), topLevel);

  const resolveRegisteredWorkspace = Effect.fn("WipSync.resolveWorkspace")(function* (input: {
    readonly projectId: ProjectId;
    readonly workspacePath?: string | undefined;
  }) {
    const root = yield* projectRoot(input.projectId);
    if (input.workspacePath === undefined) return root;
    const requested = yield* realPath(input.workspacePath);
    if (Option.isSome(requested)) {
      if (Option.getOrUndefined(yield* realPath(root)) === requested.value) return root;
      const listing = yield* run("listWorktrees", root, ["worktree", "list", "--porcelain", "-z"]);
      for (const entry of listing.stdout.split("\0")) {
        if (!entry.startsWith("worktree ")) continue;
        const candidate = entry.slice("worktree ".length);
        if (Option.getOrUndefined(yield* realPath(candidate)) === requested.value) {
          return candidate;
        }
      }
    }
    return yield* fail(
      "workspace-not-registered",
      `${input.workspacePath} isn't a checkout of this project.`,
    );
  });

  const resolveHead = Effect.fn("WipSync.resolveHead")(function* (cwd: string) {
    const head = yield* run("resolveHead", cwd, ["rev-parse", "--verify", "--quiet", "HEAD"], {
      allowNonZeroExit: true,
    });
    const sha = head.stdout.trim();
    if (head.exitCode !== 0 || !COMMIT_SHA.test(sha)) {
      return yield* fail("no-commits", "This checkout has no commits yet, so there's no base.");
    }
    return sha;
  });

  const hasCommit = (cwd: string, sha: string) =>
    run("hasCommit", cwd, ["cat-file", "-e", `${sha}^{commit}`], { allowNonZeroExit: true }).pipe(
      Effect.map((result) => result.exitCode === 0),
    );

  const readUntracked = Effect.fn("WipSync.readUntracked")(function* (cwd: string) {
    const listing = yield* run("listUntracked", cwd, [
      "ls-files",
      "--others",
      "--exclude-standard",
      "-z",
    ]);
    const files: Array<WipSyncUntrackedFile> = [];
    const unsupported: Array<string> = [];
    let total = 0;
    for (const entry of listing.stdout.split("\0")) {
      if (entry === "") continue;
      const relative = normalizeUntrackedPath(entry.replace(/\/$/u, ""));
      const absolute = path.join(cwd, entry);
      // A trailing slash is a nested repository, which a file list can't carry.
      if (relative === null || entry.endsWith("/") || (yield* isSymlink(absolute))) {
        unsupported.push(entry);
        continue;
      }
      const info = yield* fileSystem
        .stat(absolute)
        .pipe(
          Effect.mapError(
            () => new WipSyncError({ code: "git-failed", message: `Couldn't read ${entry}.` }),
          ),
        );
      if (info.type !== "File") {
        unsupported.push(entry);
        continue;
      }
      total += Number(info.size);
      if (total > WIP_SYNC_MAX_BYTES) {
        return yield* fail(
          "too-large",
          `Untracked files exceed ${WIP_SYNC_MAX_BYTES / 1024 / 1024} MB. Commit or ignore large files first.`,
        );
      }
      const bytes = yield* fileSystem
        .readFile(absolute)
        .pipe(
          Effect.mapError(
            () => new WipSyncError({ code: "git-failed", message: `Couldn't read ${entry}.` }),
          ),
        );
      files.push({ path: relative, contentBase64: Buffer.from(bytes).toString("base64") });
    }
    if (unsupported.length > 0) {
      return yield* fail(
        "unsupported-file",
        "Symlinks and nested repositories can't be transferred. Commit, ignore, or remove them first.",
        { paths: unsupported },
      );
    }
    return files;
  });

  const capture = Effect.fn("WipSync.capture")(function* (cwd: string, baseCommit: string) {
    const diff = yield* run("diff", cwd, [...DIFF_ARGS, baseCommit, "--"], {
      maxOutputBytes: WIP_SYNC_MAX_BYTES,
    });
    if (diff.stdoutTruncated) {
      return yield* fail(
        "too-large",
        `The patch exceeds ${WIP_SYNC_MAX_BYTES / 1024 / 1024} MB. Commit part of the work first.`,
      );
    }
    const branch = yield* git.readCurrentBranch(cwd).pipe(Effect.orElseSucceed(() => null));
    return {
      baseCommit,
      branch,
      patch: diff.stdout,
      untrackedFiles: yield* readUntracked(cwd),
    } satisfies WipSyncSnapshot;
  });

  type DecodedFile = { readonly path: string; readonly bytes: Uint8Array };

  const decodeFiles = Effect.fn("WipSync.decodeFiles")(function* (
    files: ReadonlyArray<WipSyncUntrackedFile>,
  ) {
    const invalid = files.filter((file) => normalizeUntrackedPath(file.path) === null);
    if (invalid.length > 0) {
      return yield* fail("invalid-path", "Some file paths point outside the checkout.", {
        paths: invalid.map((file) => file.path),
      });
    }
    const decoded: Array<DecodedFile> = files.map((file) => ({
      path: file.path,
      bytes: Buffer.from(file.contentBase64, "base64"),
    }));
    const total = decoded.reduce((sum, file) => sum + file.bytes.byteLength, 0);
    if (total > WIP_SYNC_MAX_BYTES) {
      return yield* fail("too-large", "Untracked files exceed the transfer limit.");
    }
    return decoded;
  });

  /** Refuses files that exist already or sit under a symlink, before anything is written. */
  const checkWritable = Effect.fn("WipSync.checkWritable")(function* (
    root: string,
    files: ReadonlyArray<DecodedFile>,
  ) {
    const blocked: Array<string> = [];
    for (const file of files) {
      const segments = file.path.split("/");
      let current = root;
      let ok = true;
      for (const [index, segment] of segments.entries()) {
        current = path.join(current, segment);
        if (yield* isSymlink(current)) {
          ok = false;
          break;
        }
        const last = index === segments.length - 1;
        if (last && (yield* exists(current))) ok = false;
        if (!last && (yield* exists(current))) {
          const info = yield* fileSystem.stat(current).pipe(Effect.option);
          if (Option.isNone(info) || info.value.type !== "Directory") ok = false;
        }
        if (!ok) break;
      }
      if (!ok) blocked.push(file.path);
    }
    return blocked;
  });

  /** Writes after `checkWritable` passed; returns what it created so a failure can undo it. */
  const writeFiles = Effect.fn("WipSync.writeFiles")(function* (
    root: string,
    files: ReadonlyArray<DecodedFile>,
    created: Array<string>,
  ) {
    for (const file of files) {
      const segments = file.path.split("/");
      let current = root;
      for (const segment of segments.slice(0, -1)) {
        current = path.join(current, segment);
        if (yield* isSymlink(current)) {
          return yield* fail("invalid-path", `${file.path} sits under a symlink.`, {
            paths: [file.path],
          });
        }
        if (!(yield* exists(current))) {
          yield* fileSystem
            .makeDirectory(current)
            .pipe(
              Effect.mapError(
                () =>
                  new WipSyncError({ code: "git-failed", message: `Couldn't create ${current}.` }),
              ),
            );
          created.push(current);
        }
      }
      const target = path.join(root, file.path);
      yield* fileSystem.writeFile(target, file.bytes, { flag: "wx" }).pipe(
        Effect.mapError(
          () =>
            new WipSyncError({
              code: "conflict",
              message: `Couldn't write ${file.path}; it may exist already.`,
              paths: [file.path],
            }),
        ),
      );
      created.push(target);
    }
  });

  const undoWrites = (created: ReadonlyArray<string>) =>
    Effect.forEach([...created].reverse(), (target) => fileSystem.remove(target), {
      discard: true,
    }).pipe(Effect.ignore);

  const patchFileCount = (patch: string) =>
    patch.split("\n").filter((line) => line.startsWith("diff --git ")).length;

  const checkPatch = Effect.fn("WipSync.checkPatch")(function* (cwd: string, patch: string) {
    if (patch === "") return;
    const check = yield* run("applyCheck", cwd, ["apply", "--check", "--whitespace=nowarn", "-"], {
      stdin: patch,
      allowNonZeroExit: true,
    });
    if (check.exitCode !== 0) {
      return yield* fail(
        "conflict",
        `The changes don't apply cleanly here, so nothing was changed.\n${check.stderr.trim()}`,
      );
    }
  });

  const applyPatchText = (cwd: string, patch: string) =>
    patch === ""
      ? Effect.void
      : run("apply", cwd, ["apply", "--whitespace=nowarn", "-"], { stdin: patch }).pipe(
          Effect.asVoid,
        );

  const exportWip = Effect.fn("WipSync.exportWip")(function* (input: WipSyncWorkspaceInput) {
    const cwd = yield* resolveWorkspace(input);
    return yield* capture(cwd, yield* resolveHead(cwd));
  });

  const exportBranchDiff = Effect.fn("WipSync.exportBranchDiff")(function* (
    input: WipSyncExportBranchDiffInput,
  ) {
    const cwd = yield* resolveWorkspace(input);
    let baseCommit = input.baseCommit;
    if (baseCommit === undefined) {
      const branch = yield* git.readCurrentBranch(cwd).pipe(Effect.orElseSucceed(() => null));
      const recorded =
        branch === null
          ? ""
          : (yield* run("readBase", cwd, ["config", "--get", baseConfigKey(branch)], {
              allowNonZeroExit: true,
            })).stdout.trim();
      if (recorded === "") {
        return yield* fail(
          "invalid-input",
          "This checkout wasn't created by Offload WIP, so pass the base commit to compare against.",
        );
      }
      baseCommit = recorded;
    }
    if (!COMMIT_SHA.test(baseCommit) || !(yield* hasCommit(cwd, baseCommit))) {
      return yield* fail(
        "missing-base-commit",
        `Base commit ${baseCommit} isn't in this repository.`,
        {
          baseCommit,
        },
      );
    }
    return yield* capture(cwd, baseCommit);
  });

  const applyToWorktree = Effect.fn("WipSync.applyToWorktree")(function* (
    input: WipSyncApplyToWorktreeInput,
  ) {
    const root = yield* projectRoot(input.projectId);
    const baseCommit = input.baseCommit;
    if (!COMMIT_SHA.test(baseCommit)) {
      return yield* fail("invalid-input", `${baseCommit} isn't a full commit SHA.`);
    }
    if (input.patch.length > WIP_SYNC_MAX_BYTES) {
      return yield* fail("too-large", "The patch exceeds the transfer limit.");
    }
    const branchCheck = yield* run(
      "checkBranchName",
      root,
      ["check-ref-format", "--branch", input.branchName],
      { allowNonZeroExit: true },
    );
    if (branchCheck.exitCode !== 0 || input.branchName.startsWith("-")) {
      return yield* fail("invalid-input", `${input.branchName} isn't a valid branch name.`);
    }
    const existing = yield* run(
      "branchExists",
      root,
      ["show-ref", "--verify", "--quiet", `refs/heads/${input.branchName}`],
      { allowNonZeroExit: true },
    );
    if (existing.exitCode === 0) {
      return yield* fail("invalid-input", `Branch ${input.branchName} already exists here.`);
    }
    const files = yield* decodeFiles(input.untrackedFiles);

    if (!(yield* hasCommit(root, baseCommit))) {
      const remotes = yield* run("listRemotes", root, ["remote"]);
      if (remotes.stdout.split("\n").some((name) => name.trim() === "origin")) {
        yield* run("fetchOrigin", root, ["fetch", "--quiet", "origin"], {
          timeoutMs: 120_000,
        }).pipe(Effect.ignore);
      }
      if (!(yield* hasCommit(root, baseCommit))) {
        return yield* fail(
          "missing-base-commit",
          `Commit ${baseCommit} isn't on this machine, even after fetching origin. Push it from the source machine first.`,
          { baseCommit },
        );
      }
    }

    const worktreesDirectory = yield* serverSettings.getSettings.pipe(
      Effect.map((settings) => settings.worktreesDirectory),
      Effect.orElseSucceed(() => ""),
    );
    const created = yield* git
      .createWorktree(
        { cwd: root, refName: baseCommit, newRefName: input.branchName, path: null },
        { worktreesDirectory },
      )
      .pipe(
        Effect.mapError(
          (error) =>
            new WipSyncError({
              code: "git-failed",
              message: `Couldn't create the worktree: ${error.detail}`,
            }),
        ),
      );
    const worktreePath = created.worktree.path;

    const populate = Effect.gen(function* () {
      yield* checkPatch(worktreePath, input.patch);
      const blocked = yield* checkWritable(worktreePath, files);
      if (blocked.length > 0) {
        return yield* fail("conflict", "Some files exist already in the new worktree.", {
          paths: blocked,
        });
      }
      yield* applyPatchText(worktreePath, input.patch);
      // Written files land in a worktree that is removed on failure, so they need no undo list.
      yield* writeFiles(worktreePath, files, []);
      yield* run("recordBase", root, ["config", baseConfigKey(input.branchName), baseCommit], {
        writesSharedConfig: true,
      });
    });

    yield* populate.pipe(
      Effect.tapError(() =>
        Effect.gen(function* () {
          yield* git
            .removeWorktree({ cwd: root, path: worktreePath, force: true })
            .pipe(Effect.ignore);
          yield* git
            .deleteLocalBranch({ cwd: root, refName: input.branchName, force: true })
            .pipe(Effect.ignore);
        }),
      ),
    );

    return {
      worktreePath,
      branch: input.branchName,
      baseCommit,
      appliedFilesCount: patchFileCount(input.patch) + files.length,
    } satisfies WipSyncApplyToWorktreeResult;
  });

  const applyPatch = Effect.fn("WipSync.applyPatch")(function* (input: WipSyncApplyPatchInput) {
    const cwd = yield* resolveWorkspace(input);
    if (input.patch.length > WIP_SYNC_MAX_BYTES) {
      return yield* fail("too-large", "The patch exceeds the transfer limit.");
    }
    const files = yield* decodeFiles(input.untrackedFiles);
    // Every check runs before the first write, so a refusal leaves the checkout untouched.
    yield* checkPatch(cwd, input.patch);
    const blocked = yield* checkWritable(cwd, files);
    if (blocked.length > 0) {
      return yield* fail(
        "conflict",
        "Some incoming files already exist in this checkout, so nothing was changed.",
        { paths: blocked },
      );
    }
    yield* applyPatchText(cwd, input.patch);
    const created: Array<string> = [];
    yield* writeFiles(cwd, files, created).pipe(
      Effect.tapError(() =>
        Effect.gen(function* () {
          yield* undoWrites(created);
          if (input.patch !== "") {
            yield* run("revert", cwd, ["apply", "-R", "--whitespace=nowarn", "-"], {
              stdin: input.patch,
            }).pipe(Effect.ignore);
          }
        }),
      ),
    );
    return {
      workspacePath: cwd,
      appliedFilesCount: patchFileCount(input.patch) + files.length,
    } satisfies WipSyncApplyPatchResult;
  });

  return WipSync.of({ exportWip, exportBranchDiff, applyToWorktree, applyPatch });
});

export const layer = Layer.effect(
  WipSync,
  Effect.gen(function* () {
    const projects = yield* ProjectService.ProjectService;
    return yield* make((projectId) =>
      projects.getById(projectId).pipe(
        Effect.map((project) => (Option.isSome(project) ? project.value.workspaceRoot : null)),
        Effect.orElseSucceed(() => null),
      ),
    );
  }),
);
