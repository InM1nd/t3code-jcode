// @effect-diagnostics nodeBuiltinImport:off -- Edits real workspace files the plain-Node drift check reads.
import * as NodeFS from "node:fs";
import * as NodeOS from "node:os";
import * as NodePath from "node:path";
import { assert, it } from "@effect/vitest";
import {
  ProjectBoardHandoffId,
  ProjectBoardItemId,
  ThreadId,
  type ProjectBoardHandoffFileRef,
  type ProjectBoardItem,
} from "@t3tools/contracts";
import * as Effect from "effect/Effect";
import { afterEach, beforeEach, describe } from "vite-plus/test";

import { gitBlobSha } from "../projectBoard/handoffFileRefs.ts";
import { applyTurnContext } from "./turnContextPrompt.ts";

const CARD_ID = "4dab662d-0000-4000-8000-000000000000";

let root: string;

beforeEach(() => {
  root = NodeFS.mkdtempSync(NodePath.join(NodeOS.tmpdir(), "handoff-drift-"));
  NodeFS.writeFileSync(NodePath.join(root, "a.ts"), "a\n");
  NodeFS.writeFileSync(NodePath.join(root, "b.ts"), "b\n");
});

afterEach(() => {
  NodeFS.rmSync(root, { recursive: true, force: true });
});

const sha = (text: string) => gitBlobSha(new TextEncoder().encode(text));

const card = (fileRefs?: ReadonlyArray<ProjectBoardHandoffFileRef>): ProjectBoardItem => ({
  id: ProjectBoardItemId.make(CARD_ID),
  title: "Stale-aware handoffs",
  status: "ready",
  source: "user",
  latestHandoff: {
    id: ProjectBoardHandoffId.make("handoff-1"),
    sourceThreadId: ThreadId.make("writer"),
    summary: "Hashed the files.",
    decisions: [],
    nextStep: "Check drift.",
    ...(fileRefs !== undefined ? { fileRefs } : {}),
    createdAt: "2026-10-06T00:00:00.000Z",
  },
  createdAt: "2026-10-06T00:00:00.000Z",
  updatedAt: "2026-10-06T00:00:00.000Z",
});

const turn = (threadId: string, item: ProjectBoardItem, worktreePath: string | null = root) =>
  applyTurnContext({
    text: `Implement board card ${CARD_ID.slice(0, 8)}`,
    userText: `Implement board card ${CARD_ID.slice(0, 8)}`,
    threadId: ThreadId.make(threadId),
    worktreePath,
    branch: "feature",
    boardItems: [item],
    portDiscovery: { scan: () => Effect.succeed([]) },
    getThreadTitle: () => Effect.succeed(null),
  });

const refs = [
  { path: "a.ts", blobSha: sha("a\n") },
  { path: "b.ts", blobSha: sha("b\n") },
];

describe("stale handoff warning", () => {
  it.effect("adds nothing when every recorded file still matches", () =>
    Effect.gen(function* () {
      const text = yield* turn("drift-clean", card(refs));
      assert.include(text, "Latest handoff: Hashed the files.");
      assert.notInclude(text, "Stale handoff warning");
    }),
  );

  it.effect("names a modified file", () =>
    Effect.gen(function* () {
      NodeFS.writeFileSync(NodePath.join(root, "a.ts"), "changed\n");
      const text = yield* turn("drift-modified", card(refs));
      assert.include(
        text,
        "Stale handoff warning: 1 referenced file changed since the handoff: a.ts (modified).",
      );
      assert.notInclude(text, "b.ts (");
    }),
  );

  it.effect("names a deleted file", () =>
    Effect.gen(function* () {
      NodeFS.rmSync(NodePath.join(root, "b.ts"));
      const text = yield* turn("drift-deleted", card(refs));
      assert.include(text, "1 referenced file changed since the handoff: b.ts (deleted).");
    }),
  );

  it.effect("skips the check for old handoffs and when no workspace is known", () =>
    Effect.gen(function* () {
      NodeFS.rmSync(NodePath.join(root, "b.ts"));
      assert.notInclude(yield* turn("drift-old", card()), "Stale handoff warning");
      assert.notInclude(yield* turn("drift-nowhere", card(refs), null), "Stale handoff warning");
    }),
  );
});
