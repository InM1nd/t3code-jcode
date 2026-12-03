// @effect-diagnostics nodeBuiltinImport:off -- Builds real files, symlinks, and escapes for the plain-Node hasher.
import * as NodeFS from "node:fs";
import * as NodeOS from "node:os";
import * as NodePath from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vite-plus/test";

import {
  computeHandoffFileRefs,
  detectHandoffDrift,
  formatStaleHandoffWarning,
  gitBlobSha,
  HandoffPathOutsideWorkspace,
} from "./handoffFileRefs.ts";

let root: string;
let outside: string;

beforeEach(() => {
  root = NodeFS.mkdtempSync(NodePath.join(NodeOS.tmpdir(), "handoff-refs-"));
  outside = NodeFS.mkdtempSync(NodePath.join(NodeOS.tmpdir(), "handoff-outside-"));
  NodeFS.mkdirSync(NodePath.join(root, "src"));
  NodeFS.writeFileSync(NodePath.join(root, "src", "a.ts"), "hello\n");
  NodeFS.writeFileSync(NodePath.join(outside, "secret.txt"), "secret\n");
});

afterEach(() => {
  NodeFS.rmSync(root, { recursive: true, force: true });
  NodeFS.rmSync(outside, { recursive: true, force: true });
});

describe("handoffFileRefs", () => {
  it("hashes like git hash-object", () => {
    expect(gitBlobSha(new TextEncoder().encode("hello\n"))).toBe(
      "ce013625030ba8dba906f756967f9e9ca394464a",
    );
  });

  it("records existing files once, as workspace-relative paths, and skips missing ones", async () => {
    const refs = await computeHandoffFileRefs(root, [
      "src/a.ts",
      "./src/../src/a.ts",
      NodePath.join(root, "src", "a.ts"),
      "src/missing.ts",
      "src",
    ]);
    expect(refs).toEqual([
      { path: "src/a.ts", blobSha: "ce013625030ba8dba906f756967f9e9ca394464a" },
    ]);
  });

  it("rejects paths outside the workspace, including through a symlink", async () => {
    NodeFS.symlinkSync(outside, NodePath.join(root, "escape"));
    for (const requested of [
      "../secret.txt",
      NodePath.join(outside, "secret.txt"),
      "escape/secret.txt",
    ]) {
      await expect(computeHandoffFileRefs(root, [requested])).rejects.toBeInstanceOf(
        HandoffPathOutsideWorkspace,
      );
    }
  });

  it("reports modified and deleted files and nothing for unchanged ones", async () => {
    NodeFS.writeFileSync(NodePath.join(root, "b.ts"), "b\n");
    NodeFS.writeFileSync(NodePath.join(root, "c.ts"), "c\n");
    const refs = await computeHandoffFileRefs(root, ["src/a.ts", "b.ts", "c.ts"]);
    expect(await detectHandoffDrift(root, refs)).toEqual([]);
    expect(formatStaleHandoffWarning([])).toBeNull();

    NodeFS.writeFileSync(NodePath.join(root, "b.ts"), "changed\n");
    NodeFS.rmSync(NodePath.join(root, "c.ts"));
    const drift = await detectHandoffDrift(root, refs);
    expect(drift).toEqual([
      { path: "b.ts", state: "modified" },
      { path: "c.ts", state: "deleted" },
    ]);
    expect(formatStaleHandoffWarning(drift)).toContain(
      "2 referenced files changed since the handoff: b.ts (modified), c.ts (deleted)",
    );
  });
});
