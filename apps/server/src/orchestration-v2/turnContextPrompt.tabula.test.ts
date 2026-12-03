// @effect-diagnostics nodeBuiltinImport:off -- Builds a real workspace the plain-Node tabula loader reads.
import * as NodeFS from "node:fs";
import * as NodeOS from "node:os";
import * as NodePath from "node:path";
import { assert, it } from "@effect/vitest";
import { ProjectBoardItemId, ThreadId, type ProjectBoardItem } from "@t3tools/contracts";
import * as Effect from "effect/Effect";
import { afterEach, beforeEach, describe } from "vite-plus/test";

import type { TabulaRunner } from "../projectBoard/tabulaContext.ts";
import { applyTurnContext, setTurnTabulaRunnerForTests } from "./turnContextPrompt.ts";

const CARD_ID = "e8afe0a3-0000-4000-8000-000000000000";

let root: string;
let calls: Array<ReadonlyArray<string>>;

const runner =
  (stdout: string | null): TabulaRunner =>
  async (args) => {
    calls.push(args);
    return stdout;
  };

beforeEach(() => {
  root = NodeFS.mkdtempSync(NodePath.join(NodeOS.tmpdir(), "turn-tabula-"));
  NodeFS.mkdirSync(NodePath.join(root, ".tabula"));
  NodeFS.writeFileSync(NodePath.join(root, ".tabula", "ENTRY.md"), "# Guide\n");
  calls = [];
});

afterEach(() => {
  setTurnTabulaRunnerForTests(null);
  NodeFS.rmSync(root, { recursive: true, force: true });
});

const card = (importantFiles: ReadonlyArray<string>): ProjectBoardItem => ({
  id: ProjectBoardItemId.make(CARD_ID),
  title: "Tabula Board integration",
  status: "ready",
  source: "user",
  brief: {
    goal: "Inject the project guide.",
    acceptanceCriteria: [],
    importantFiles,
    notes: null,
  },
  createdAt: "2026-12-03T00:00:00.000Z",
  updatedAt: "2026-12-03T00:00:00.000Z",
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

describe("tabula project guide on card start", () => {
  it.effect("puts the guide right under the card brief", () =>
    Effect.gen(function* () {
      setTurnTabulaRunnerForTests(runner("## src/a.ts\nUse Effect.fn."));
      const text = yield* turn("tabula-guide", card(["src/a.ts"]));
      assert.include(
        text,
        "</t3_board_card>\n\nProject guide (tabula):\n## src/a.ts\nUse Effect.fn.",
      );
      assert.isBelow(text.indexOf("Project guide (tabula):"), text.indexOf("Implement board card"));
      assert.deepStrictEqual(calls, [
        ["context", ".", "--max-bytes", "4000", "--files", "src/a.ts"],
      ]);
    }),
  );

  it.effect("adds nothing when tabula has no answer", () =>
    Effect.gen(function* () {
      setTurnTabulaRunnerForTests(runner(null));
      const text = yield* turn("tabula-none", card(["src/a.ts"]));
      assert.include(text, "</t3_board_card>\n\n<t3_workspace_scope>");
      assert.notInclude(text, "Project guide");
    }),
  );

  it.effect("skips tabula without important files, a guide, or a workspace", () =>
    Effect.gen(function* () {
      setTurnTabulaRunnerForTests(runner("guide"));
      assert.notInclude(yield* turn("tabula-no-files", card([])), "Project guide");
      assert.notInclude(yield* turn("tabula-no-root", card(["src/a.ts"]), null), "Project guide");
      NodeFS.rmSync(NodePath.join(root, ".tabula"), { recursive: true });
      assert.notInclude(yield* turn("tabula-no-entry", card(["src/a.ts"])), "Project guide");
      assert.deepStrictEqual(calls, []);
    }),
  );
});
