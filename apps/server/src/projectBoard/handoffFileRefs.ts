// @effect-diagnostics nodeBuiltinImport:off -- turnContextPrompt callers cannot take FileSystem/ProcessRunner requirements.
/**
 * File hashes a board handoff records, and the drift check a later turn runs.
 *
 * Plain Node APIs keep this usable from `turnContextPrompt.ts`: its upstream
 * callers would need edits to provide FileSystem or ProcessRunner.
 */
import {
  PROJECT_BOARD_HANDOFF_FILE_REF_LIMIT,
  type ProjectBoardHandoffFileRef,
} from "@t3tools/contracts";
import * as Schema from "effect/Schema";
import * as NodeChildProcess from "node:child_process";
import * as NodeCrypto from "node:crypto";
import * as NodeFSP from "node:fs/promises";
import * as NodePath from "node:path";

/** Larger files are skipped instead of read whole into memory. */
const MAX_HASHED_FILE_BYTES = 8 * 1024 * 1024;

export class HandoffPathOutsideWorkspace extends Schema.TaggedError<HandoffPathOutsideWorkspace>()(
  "HandoffPathOutsideWorkspace",
  { requestedPath: Schema.String },
) {
  override get message(): string {
    return `'${this.requestedPath}' is outside the project workspace.`;
  }
}

/** Git's blob id for these bytes, the same `git hash-object` prints for an unfiltered file. */
export function gitBlobSha(bytes: Uint8Array): string {
  return NodeCrypto.createHash("sha1")
    .update(`blob ${bytes.byteLength}\0`)
    .update(bytes)
    .digest("hex");
}

const isInside = (root: string, target: string) => {
  const relative = NodePath.relative(root, target);
  return (
    relative !== "" &&
    relative !== ".." &&
    !relative.startsWith(`..${NodePath.sep}`) &&
    !NodePath.isAbsolute(relative)
  );
};

/**
 * The workspace-relative POSIX path for `requested`, or a throw when it
 * resolves outside `root`, including through a symlink.
 */
export async function resolveInside(
  root: string,
  requested: string,
): Promise<{ readonly relative: string; readonly absolute: string }> {
  const realRoot = await NodeFSP.realpath(root);
  const absolute = NodePath.resolve(realRoot, requested);
  if (!isInside(realRoot, absolute))
    throw new HandoffPathOutsideWorkspace({ requestedPath: requested });
  const real = await NodeFSP.realpath(absolute).catch(() => null);
  if (real !== null && !isInside(realRoot, real))
    throw new HandoffPathOutsideWorkspace({ requestedPath: requested });
  return {
    relative: NodePath.relative(realRoot, absolute).split(NodePath.sep).join("/"),
    absolute,
  };
}

/** The file's blob sha, or null when it is missing, not a regular file, or too large. */
async function hashFile(absolute: string): Promise<string | null> {
  const stat = await NodeFSP.stat(absolute).catch(() => null);
  if (!stat?.isFile() || stat.size > MAX_HASHED_FILE_BYTES) return null;
  const bytes = await NodeFSP.readFile(absolute).catch(() => null);
  return bytes === null ? null : gitBlobSha(bytes);
}

/**
 * Hashes each requested file. Missing files are skipped; a path outside the
 * workspace throws `HandoffPathOutsideWorkspace` so the caller hears about it.
 */
export async function computeHandoffFileRefs(
  root: string,
  requestedPaths: ReadonlyArray<string>,
): Promise<ProjectBoardHandoffFileRef[]> {
  const resolved = await Promise.all(
    requestedPaths.map((requested) => resolveInside(root, requested)),
  );
  const unique = [...new Map(resolved.map((entry) => [entry.relative, entry])).values()].slice(
    0,
    PROJECT_BOARD_HANDOFF_FILE_REF_LIMIT,
  );
  const refs = await Promise.all(
    unique.map(async (entry) => {
      const blobSha = await hashFile(entry.absolute);
      return blobSha === null ? null : { path: entry.relative, blobSha };
    }),
  );
  return refs.filter((ref) => ref !== null);
}

/** HEAD of the workspace, or null outside a Git checkout. */
export function readBaseCommit(root: string): Promise<string | null> {
  const env = { ...process.env };
  delete env.GIT_DIR;
  delete env.GIT_WORK_TREE;
  delete env.GIT_INDEX_FILE;
  return new Promise((resolve) => {
    NodeChildProcess.execFile(
      "git",
      ["-C", root, "rev-parse", "--verify", "--quiet", "HEAD"],
      { env, timeout: 2_000 },
      (error, stdout) => {
        const sha = stdout.trim();
        resolve(error || !/^[0-9a-f]{40,64}$/u.test(sha) ? null : sha);
      },
    );
  });
}

export interface HandoffFileDrift {
  readonly path: string;
  readonly state: "modified" | "deleted";
}

/** Recorded files whose bytes changed or that are gone. Paths that now escape the root count as deleted. */
export async function detectHandoffDrift(
  root: string,
  fileRefs: ReadonlyArray<ProjectBoardHandoffFileRef>,
): Promise<HandoffFileDrift[]> {
  const results = await Promise.all(
    fileRefs.map(async (ref): Promise<HandoffFileDrift | null> => {
      const resolved = await resolveInside(root, ref.path).catch(() => null);
      const current = resolved === null ? null : await hashFile(resolved.absolute);
      if (current === null) return { path: ref.path, state: "deleted" };
      return current === ref.blobSha ? null : { path: ref.path, state: "modified" };
    }),
  );
  return results.filter((entry) => entry !== null);
}

export function formatStaleHandoffWarning(drift: ReadonlyArray<HandoffFileDrift>): string | null {
  if (drift.length === 0) return null;
  const files = drift.map((entry) => `${entry.path} (${entry.state})`).join(", ");
  return `Stale handoff warning: ${drift.length} referenced file${drift.length === 1 ? "" : "s"} changed since the handoff: ${files}. Re-read them before relying on it.`;
}
