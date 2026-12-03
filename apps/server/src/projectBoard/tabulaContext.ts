// @effect-diagnostics nodeBuiltinImport:off -- turnContextPrompt callers cannot take FileSystem/ProcessRunner requirements.
/**
 * Budgeted `tabula context` output for a board card's important files.
 *
 * Optional by design: a project without `.tabula/ENTRY.md`, a host without
 * the `tabula` binary, or a slow or failing run all yield `null`.
 */
import * as NodeChildProcess from "node:child_process";
import * as NodeFSP from "node:fs/promises";
import * as NodePath from "node:path";

import { resolveInside } from "./handoffFileRefs.ts";

export const TABULA_CONTEXT_FILE_LIMIT = 50;
const DEFAULT_MAX_BYTES = 4_000;
const DEFAULT_TIMEOUT_MS = 1_500;

/** Stdout of a usable run (exit 0 or 1), or null for a missing binary, timeout, signal, or exit >= 2. */
export type TabulaRunner = (
  args: ReadonlyArray<string>,
  options: { readonly cwd: string; readonly timeoutMs: number },
) => Promise<string | null>;

export const execFileTabulaRunner =
  (binary = "tabula"): TabulaRunner =>
  (args, options) =>
    new Promise((resolve) => {
      NodeChildProcess.execFile(
        binary,
        [...args],
        {
          cwd: options.cwd,
          timeout: options.timeoutMs,
          killSignal: "SIGKILL",
          maxBuffer: 1024 * 1024,
          windowsHide: true,
        },
        (error, stdout) => {
          // Exit 1 means cited files drifted: stdout still holds the guide, with stale markers.
          const usable = !error || (!error.killed && !error.signal && error.code === 1);
          resolve(usable ? stdout : null);
        },
      );
    });

/** `text` cut to at most `maxBytes` UTF-8 bytes without splitting a character. */
export function truncateUtf8(text: string, maxBytes: number): string {
  const bytes = Buffer.from(text, "utf8");
  if (bytes.byteLength <= maxBytes) return text;
  let end = Math.max(0, maxBytes);
  while (end > 0 && ((bytes[end] ?? 0) & 0xc0) === 0x80) end -= 1;
  return bytes.subarray(0, end).toString("utf8");
}

/**
 * Workspace-relative POSIX paths that stay inside `workspaceRoot` (symlinks
 * included), deduplicated and capped. A leading `-` would read as a tabula flag.
 */
export async function sanitizeTabulaFilePaths(
  workspaceRoot: string,
  filePaths: ReadonlyArray<string>,
): Promise<string[]> {
  const resolved = await Promise.all(
    filePaths.map((requested) =>
      resolveInside(workspaceRoot, requested).then(
        (entry) => entry.relative,
        () => null,
      ),
    ),
  );
  const valid = resolved.filter(
    (relative): relative is string => relative !== null && !relative.startsWith("-"),
  );
  return [...new Set(valid)].slice(0, TABULA_CONTEXT_FILE_LIMIT);
}

export async function loadTabulaContext(input: {
  readonly workspaceRoot: string;
  readonly filePaths: ReadonlyArray<string>;
  readonly maxBytes?: number;
  readonly timeoutMs?: number;
  readonly run?: TabulaRunner;
}): Promise<string | null> {
  try {
    const maxBytes = input.maxBytes ?? DEFAULT_MAX_BYTES;
    const entry = await NodeFSP.stat(
      NodePath.join(input.workspaceRoot, ".tabula", "ENTRY.md"),
    ).catch(() => null);
    if (!entry?.isFile()) return null;
    const files = await sanitizeTabulaFilePaths(input.workspaceRoot, input.filePaths);
    if (files.length === 0) return null;
    const run = input.run ?? execFileTabulaRunner();
    // `--files` consumes every following non-flag argument, so it goes last.
    const stdout = await run(
      ["context", ".", "--max-bytes", String(maxBytes), "--files", ...files],
      {
        cwd: input.workspaceRoot,
        timeoutMs: input.timeoutMs ?? DEFAULT_TIMEOUT_MS,
      },
    );
    const output = stdout?.trim() ?? "";
    const [header, , status] = output.split(/\r?\n/u, 3);
    if (header === "Tabula context (UTF-8 bytes)" && status === 'status: "no_matches"') {
      return null;
    }
    return truncateUtf8(output, maxBytes).trim() || null;
  } catch {
    return null;
  }
}
