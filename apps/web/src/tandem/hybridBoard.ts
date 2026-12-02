import type { EnvironmentId, ProjectBoardItem, ProjectId } from "@t3tools/contracts";

import { buildBoardImplementPrompt } from "../components/ProjectBoardPanel.logic";
import { buildTandemDelegationPrompt, isTandemDelegation } from "./delegationQueue";

/** One environment that has the logical project registered (see `useLogicalProjectEnvironments`). */
export interface BoardEnvironment {
  readonly environmentId: EnvironmentId;
  readonly projectId: ProjectId;
  readonly label: string;
  readonly isPrimary: boolean;
}

export function boardEnvironments(
  options: ReadonlyArray<{
    readonly environmentId: EnvironmentId;
    readonly projectId: ProjectId | null;
    readonly label: string;
    readonly isPrimary: boolean;
  }>,
): BoardEnvironment[] {
  const out: BoardEnvironment[] = [];
  for (const option of options) {
    if (option.projectId === null) continue;
    out.push({
      environmentId: option.environmentId,
      projectId: option.projectId,
      label: option.label,
      isPrimary: option.isPrimary,
    });
  }
  return out;
}

export interface BoardSource {
  readonly environmentId: EnvironmentId;
  readonly projectId: ProjectId;
  /** The primary's board, shared with this environment, is the default; null when there is nothing to switch to. */
  readonly shared: { readonly primary: BoardEnvironment; readonly showingPrimary: boolean } | null;
}

/**
 * A thread on a worker machine sees the primary's board, since that is where
 * the project's cards live. Its own local board stays one switch away.
 */
export function resolveBoardSource(input: {
  readonly currentEnvironmentId: EnvironmentId;
  readonly currentProjectId: ProjectId;
  readonly environments: ReadonlyArray<BoardEnvironment>;
  readonly preferLocal: boolean;
}): BoardSource {
  const local = { environmentId: input.currentEnvironmentId, projectId: input.currentProjectId };
  const primary = input.environments.find((environment) => environment.isPrimary);
  if (!primary || primary.environmentId === input.currentEnvironmentId) {
    return { ...local, shared: null };
  }
  if (input.preferLocal) return { ...local, shared: { primary, showingPrimary: false } };
  return {
    environmentId: primary.environmentId,
    projectId: primary.projectId,
    shared: { primary, showingPrimary: true },
  };
}

export type BoardCardStartPlan =
  /** Text goes into the composer the board sits beside. */
  | { readonly kind: "composer"; readonly prompt: string }
  /** A new draft opens on the target environment's copy of the project. */
  | {
      readonly kind: "newDraft";
      readonly environmentId: EnvironmentId;
      readonly projectId: ProjectId;
      readonly prompt: string;
    };

/**
 * Only the board's own server can expand a card id into its brief, so a
 * target on another environment gets the card's full context as text.
 */
export function planBoardCardStart(input: {
  readonly item: ProjectBoardItem;
  readonly boardEnvironmentId: EnvironmentId;
  readonly composerEnvironmentId: EnvironmentId;
  readonly target: Pick<BoardEnvironment, "environmentId" | "projectId" | "label">;
  readonly boardLabel: string;
}): BoardCardStartPlan {
  const prompt =
    input.target.environmentId === input.boardEnvironmentId
      ? isTandemDelegation(input.item)
        ? buildTandemDelegationPrompt(input.item)
        : buildBoardImplementPrompt(input.item)
      : buildRemoteBoardCardPrompt(input.item, input.boardLabel);
  if (input.target.environmentId === input.composerEnvironmentId) {
    return { kind: "composer", prompt };
  }
  return {
    kind: "newDraft",
    environmentId: input.target.environmentId,
    projectId: input.target.projectId,
    prompt,
  };
}

export function buildRemoteBoardCardPrompt(item: ProjectBoardItem, boardLabel: string): string {
  const lines = [`Work on this project board card: ${item.title}`];
  if (item.brief) {
    lines.push("", `Goal: ${item.brief.goal}`);
    if (item.brief.acceptanceCriteria.length > 0) {
      lines.push("Acceptance criteria:", ...item.brief.acceptanceCriteria.map((v) => `- ${v}`));
    }
    if (item.brief.importantFiles.length > 0) {
      lines.push("Important files:", ...item.brief.importantFiles.map((v) => `- ${v}`));
    }
    if (item.brief.notes) lines.push(`Notes: ${item.brief.notes}`);
  }
  if (item.notes?.trim()) lines.push("", `Card notes: ${item.notes.trim()}`);
  if (item.latestHandoff) {
    lines.push("", `Latest handoff: ${item.latestHandoff.summary}`);
    if (item.latestHandoff.decisions.length > 0) {
      lines.push("Decisions:", ...item.latestHandoff.decisions.map((v) => `- ${v}`));
    }
    lines.push(`Next step: ${item.latestHandoff.nextStep}`);
  }
  lines.push(
    "",
    `This card (id ${item.id}) lives on the ${boardLabel} board, not this machine's, so the board tools here cannot find it. When you finish, end with a short summary of what you did and what is left.`,
  );
  return lines.join("\n");
}
