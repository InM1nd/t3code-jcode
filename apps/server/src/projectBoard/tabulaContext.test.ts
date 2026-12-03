// @effect-diagnostics nodeBuiltinImport:off -- Builds real workspaces and fake tabula binaries on disk.
import * as NodeFS from "node:fs";
import * as NodeOS from "node:os";
import * as NodePath from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vite-plus/test";

import {
  TABULA_CONTEXT_FILE_LIMIT,
  execFileTabulaRunner,
  loadTabulaContext,
  sanitizeTabulaFilePaths,
  truncateUtf8,
  type TabulaRunner,
} from "./tabulaContext.ts";

let base: string;
let root: string;

beforeEach(() => {
  base = NodeFS.realpathSync(NodeFS.mkdtempSync(NodePath.join(NodeOS.tmpdir(), "tabula-context-")));
  root = NodePath.join(base, "repo");
  NodeFS.mkdirSync(NodePath.join(root, ".tabula"), { recursive: true });
  NodeFS.mkdirSync(NodePath.join(root, "src"));
  NodeFS.writeFileSync(NodePath.join(root, ".tabula", "ENTRY.md"), "# Guide\n");
  NodeFS.writeFileSync(NodePath.join(root, "src", "a.ts"), "a\n");
  NodeFS.writeFileSync(NodePath.join(base, "secret.txt"), "secret\n");
});

afterEach(() => {
  NodeFS.rmSync(base, { recursive: true, force: true });
});

const recordingRunner = (stdout: string | null) => {
  const calls: Array<{ args: ReadonlyArray<string>; cwd: string; timeoutMs: number }> = [];
  const run: TabulaRunner = async (args, options) => {
    calls.push({ args, ...options });
    return stdout;
  };
  return { run, calls };
};

/** A fake `tabula` executable: a Node script that records argv and runs `body`. */
const fakeBinary = (body: string): string => {
  const path = NodePath.join(base, "fake-tabula");
  NodeFS.writeFileSync(path, `#!${process.execPath}\n${body}\n`, { mode: 0o755 });
  return path;
};

describe("loadTabulaContext", () => {
  it("does not spawn tabula when the project has no .tabula/ENTRY.md", async () => {
    NodeFS.rmSync(NodePath.join(root, ".tabula"), { recursive: true });
    const { run, calls } = recordingRunner("guide");
    expect(await loadTabulaContext({ workspaceRoot: root, filePaths: ["src/a.ts"], run })).toBe(
      null,
    );
    expect(calls).toEqual([]);
  });

  it("passes sanitized files as repeated --files values, last, with the byte budget", async () => {
    const { run, calls } = recordingRunner("  ## src/a.ts\nKeep it small.\n\n");
    const output = await loadTabulaContext({
      workspaceRoot: root,
      filePaths: ["src/a.ts", "./src/a.ts", "src/new.ts"],
      maxBytes: 1234,
      timeoutMs: 900,
      run,
    });
    expect(output).toBe("## src/a.ts\nKeep it small.");
    expect(calls).toEqual([
      {
        args: ["context", ".", "--max-bytes", "1234", "--files", "src/a.ts", "src/new.ts"],
        cwd: root,
        timeoutMs: 900,
      },
    ]);
  });

  it("returns null without spawning when every path escapes the workspace", async () => {
    NodeFS.symlinkSync(NodePath.join(base, "secret.txt"), NodePath.join(root, "link.txt"));
    const { run, calls } = recordingRunner("guide");
    const output = await loadTabulaContext({
      workspaceRoot: root,
      filePaths: ["../secret.txt", NodePath.join(base, "secret.txt"), "link.txt", ".", "-rf"],
      run,
    });
    expect(output).toBe(null);
    expect(calls).toEqual([]);
  });

  it("returns null for empty output", async () => {
    const { run } = recordingRunner("  \n");
    expect(await loadTabulaContext({ workspaceRoot: root, filePaths: ["src/a.ts"], run })).toBe(
      null,
    );
  });

  it("returns null when the project guide has no matching sections", async () => {
    const { run } = recordingRunner(
      'Tabula context (UTF-8 bytes)\nCaller assertions are not proof of correctness or test execution.\nstatus: "no_matches"\nunknown_paths: ["src/a.ts"]\n',
    );
    expect(await loadTabulaContext({ workspaceRoot: root, filePaths: ["src/a.ts"], run })).toBe(
      null,
    );
  });

  it("caps output at maxBytes UTF-8 bytes without splitting a character", async () => {
    const { run } = recordingRunner(`ab${"é".repeat(10)}`);
    const output = await loadTabulaContext({
      workspaceRoot: root,
      filePaths: ["src/a.ts"],
      maxBytes: 7,
      run,
    });
    expect(output).toBe("abéé");
    expect(Buffer.byteLength(output ?? "")).toBeLessThanOrEqual(7);
  });
});

describe("execFileTabulaRunner", () => {
  const load = (binary: string, timeoutMs = 5_000) =>
    loadTabulaContext({
      workspaceRoot: root,
      filePaths: ["src/a.ts"],
      timeoutMs,
      run: execFileTabulaRunner(binary),
    });

  it("returns null when the binary does not exist", async () => {
    expect(await load(NodePath.join(base, "missing-tabula"))).toBe(null);
  });

  it("returns null on a non-zero exit", async () => {
    expect(await load(fakeBinary(`process.stdout.write("partial"); process.exit(2);`))).toBe(null);
  });

  it("returns the stale guide output on exit 1", async () => {
    expect(
      await load(
        fakeBinary(`process.stdout.write("## src/a.ts\\n[stale] guide"); process.exit(1);`),
      ),
    ).toBe("## src/a.ts\n[stale] guide");
  });

  it("returns null on exit 1 with empty stdout", async () => {
    expect(await load(fakeBinary(`process.exit(1);`))).toBe(null);
  });

  it("returns null when tabula outlives the timeout", async () => {
    expect(await load(fakeBinary(`setTimeout(() => {}, 10_000);`), 200)).toBe(null);
  });

  it("returns stdout from a real process without a shell", async () => {
    const output = await load(
      fakeBinary(
        `process.stdout.write(JSON.stringify([process.cwd(), ...process.argv.slice(2)]));`,
      ),
    );
    expect(JSON.parse(output ?? "null")).toEqual([
      root,
      "context",
      ".",
      "--max-bytes",
      "4000",
      "--files",
      "src/a.ts",
    ]);
  });
});

describe("sanitizeTabulaFilePaths", () => {
  it("dedupes and caps the file list", async () => {
    const many = Array.from({ length: TABULA_CONTEXT_FILE_LIMIT + 10 }, (_, i) => `f${i}.ts`);
    const files = await sanitizeTabulaFilePaths(root, ["src/a.ts", "src//a.ts", ...many]);
    expect(files).toHaveLength(TABULA_CONTEXT_FILE_LIMIT);
    expect(files.slice(0, 2)).toEqual(["src/a.ts", "f0.ts"]);
  });
});

describe("truncateUtf8", () => {
  it("leaves short text alone", () => {
    expect(truncateUtf8("héllo", 100)).toBe("héllo");
  });
});
