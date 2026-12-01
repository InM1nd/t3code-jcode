import type { EnvironmentId, ProjectBoardItem, ProjectId } from "@t3tools/contracts";
import { describe, expect, it } from "vite-plus/test";

import {
  boardEnvironments,
  buildRemoteBoardCardPrompt,
  planBoardCardStart,
  resolveBoardSource,
} from "./hybridBoard";

const MAC = "env-mac" as EnvironmentId;
const PC = "env-pc" as EnvironmentId;
const MAC_PROJECT = "project-mac" as ProjectId;
const PC_PROJECT = "project-pc" as ProjectId;

const mac = { environmentId: MAC, projectId: MAC_PROJECT, label: "MacBook", isPrimary: true };
const pc = { environmentId: PC, projectId: PC_PROJECT, label: "PC", isPrimary: false };

const card: ProjectBoardItem = {
  id: "5e467782-0000-4000-8000-000000000000" as ProjectBoardItem["id"],
  title: "Hybrid board",
  status: "backlog",
  notes: "Card note",
  brief: {
    goal: "Share the board",
    acceptanceCriteria: ["Primary board by default", "Target picker"],
    importantFiles: ["apps/web/src/tandem/hybridBoard.ts"],
    notes: "Keep it small",
  },
  latestHandoff: {
    id: "handoff-1" as never,
    sourceThreadId: "thread-1" as never,
    summary: "Explored the panel.",
    decisions: ["Lazy-load the surface"],
    nextStep: "Write the menu.",
    createdAt: "2026-01-01T00:00:00.000Z",
  },
  source: "user",
  sourceThreadId: null,
  createdAt: "2026-01-01T00:00:00.000Z",
  updatedAt: "2026-01-01T00:00:00.000Z",
};

describe("boardEnvironments", () => {
  it("keeps only environments that have the project registered", () => {
    expect(boardEnvironments([mac, { ...pc, projectId: null }])).toEqual([mac]);
  });
});

describe("resolveBoardSource", () => {
  it("shows the primary's board on a remote thread by default", () => {
    expect(
      resolveBoardSource({
        currentEnvironmentId: PC,
        currentProjectId: PC_PROJECT,
        environments: [mac, pc],
        preferLocal: false,
      }),
    ).toEqual({
      environmentId: MAC,
      projectId: MAC_PROJECT,
      shared: { primary: mac, showingPrimary: true },
    });
  });

  it("switches to the local board and keeps the way back", () => {
    expect(
      resolveBoardSource({
        currentEnvironmentId: PC,
        currentProjectId: PC_PROJECT,
        environments: [mac, pc],
        preferLocal: true,
      }),
    ).toEqual({
      environmentId: PC,
      projectId: PC_PROJECT,
      shared: { primary: mac, showingPrimary: false },
    });
  });

  it("falls back to the current environment without a primary match", () => {
    expect(
      resolveBoardSource({
        currentEnvironmentId: PC,
        currentProjectId: PC_PROJECT,
        environments: [pc],
        preferLocal: false,
      }),
    ).toEqual({ environmentId: PC, projectId: PC_PROJECT, shared: null });
  });

  it("adds nothing on the primary itself", () => {
    expect(
      resolveBoardSource({
        currentEnvironmentId: MAC,
        currentProjectId: MAC_PROJECT,
        environments: [mac, pc],
        preferLocal: false,
      }),
    ).toEqual({ environmentId: MAC, projectId: MAC_PROJECT, shared: null });
  });
});

describe("planBoardCardStart", () => {
  it("keeps the short card reference in this thread when it runs on the board's machine", () => {
    expect(
      planBoardCardStart({
        item: card,
        boardEnvironmentId: MAC,
        composerEnvironmentId: MAC,
        target: mac,
        boardLabel: "MacBook",
      }),
    ).toEqual({
      kind: "composer",
      prompt: `Work on project board card ${card.id}: Hybrid board`,
    });
  });

  it("opens a draft on the board's machine with the short reference from a remote thread", () => {
    expect(
      planBoardCardStart({
        item: card,
        boardEnvironmentId: MAC,
        composerEnvironmentId: PC,
        target: mac,
        boardLabel: "MacBook",
      }),
    ).toEqual({
      kind: "newDraft",
      environmentId: MAC,
      projectId: MAC_PROJECT,
      prompt: `Work on project board card ${card.id}: Hybrid board`,
    });
  });

  it("sends the full card to another machine's composer", () => {
    const plan = planBoardCardStart({
      item: card,
      boardEnvironmentId: MAC,
      composerEnvironmentId: PC,
      target: pc,
      boardLabel: "MacBook",
    });
    expect(plan).toEqual({ kind: "composer", prompt: buildRemoteBoardCardPrompt(card, "MacBook") });
  });

  it("opens a draft with the full card on another machine", () => {
    const plan = planBoardCardStart({
      item: card,
      boardEnvironmentId: MAC,
      composerEnvironmentId: MAC,
      target: pc,
      boardLabel: "MacBook",
    });
    expect(plan).toEqual({
      kind: "newDraft",
      environmentId: PC,
      projectId: PC_PROJECT,
      prompt: buildRemoteBoardCardPrompt(card, "MacBook"),
    });
  });
});

describe("buildRemoteBoardCardPrompt", () => {
  it("carries the brief, notes, and latest handoff as text", () => {
    expect(buildRemoteBoardCardPrompt(card, "MacBook")).toBe(
      [
        "Work on this project board card: Hybrid board",
        "",
        "Goal: Share the board",
        "Acceptance criteria:",
        "- Primary board by default",
        "- Target picker",
        "Important files:",
        "- apps/web/src/tandem/hybridBoard.ts",
        "Notes: Keep it small",
        "",
        "Card notes: Card note",
        "",
        "Latest handoff: Explored the panel.",
        "Decisions:",
        "- Lazy-load the surface",
        "Next step: Write the menu.",
        "",
        `This card (id ${card.id}) lives on the MacBook board, not this machine's, so the board tools here cannot find it. When you finish, end with a short summary of what you did and what is left.`,
      ].join("\n"),
    );
  });
});
