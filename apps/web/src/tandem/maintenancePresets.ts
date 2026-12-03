import type {
  ModelSelection,
  ProjectId,
  ScheduledTask,
  ScheduledTaskUpsertInput,
  ScheduledTaskUpsertSchedule,
} from "@t3tools/contracts";

export type MaintenancePresetId = "upstreamDrift" | "branchHygiene";

export interface MaintenancePreset {
  readonly id: MaintenancePresetId;
  readonly title: string;
  readonly cadence: string;
  readonly schedule: ScheduledTaskUpsertSchedule;
  readonly prompt: string;
}

const UPSTREAM_DRIFT_PROMPT = `Weekly upstream drift dry-run. Do not commit, push, or change this checkout or any existing worktree.

1. Run \`git fetch upstream\` and \`git fetch origin\`. If there is no \`upstream\` remote, stop and report that.
2. Create a temporary worktree next to this checkout: \`git worktree add --detach ../$(basename "$PWD")-drift-$(date +%Y%m%d) origin/main\`.
3. In it, run \`git merge --no-commit --no-ff upstream/main\`. Record the incoming commit count (\`git rev-list --count origin/main..upstream/main\`) and the conflicted files (\`git diff --name-only --diff-filter=U\`).
4. If nothing conflicts, run \`vp i\` and \`vp run typecheck\` there and summarize failures by package (at most 20 errors). If files conflict, skip the typecheck.
5. Always clean up, even after a failure: \`git merge --abort\`, \`git worktree remove --force <path>\`, \`git worktree prune\`.
6. Reply with only this report, ready to paste into a Board card:

Upstream drift <date>
- Incoming commits: <n>
- Conflicts: <files, or none>
- Typecheck: <pass, failures by package, or skipped>
- Next step: <one line>`;

const BRANCH_HYGIENE_PROMPT = `Nightly branch hygiene check. Read-only: do not commit, push, rebase, reset, or delete anything.

1. Run \`git fetch --prune origin\`, then list local branches by recent commit (\`git for-each-ref refs/heads --sort=-committerdate\`) and \`git worktree list\`.
2. For each branch committed in the last 14 days that is not \`main\`: ahead/behind \`origin/main\`, whether its upstream is gone, and whether its worktree has uncommitted changes.
3. In each of those worktrees that has \`node_modules\`, run \`vp run check:changed\` and note pass or the first failures. Skip worktrees without dependencies and say so.
4. Reply with only this report:

Branch hygiene <date>
| branch | ahead/behind | dirty | check:changed | note |
Then list branches that look merged or abandoned as cleanup suggestions.`;

export const MAINTENANCE_PRESETS: ReadonlyArray<MaintenancePreset> = [
  {
    id: "upstreamDrift",
    title: "Weekly upstream/main drift dry-run",
    cadence: "Mondays 09:00",
    schedule: { type: "fixed_time", timeOfDay: "09:00", weekdays: [1] },
    prompt: UPSTREAM_DRIFT_PROMPT,
  },
  {
    id: "branchHygiene",
    title: "Nightly branch hygiene check",
    cadence: "Daily 03:00",
    schedule: { type: "fixed_time", timeOfDay: "03:00" },
    prompt: BRANCH_HYGIENE_PROMPT,
  },
];

/**
 * The preset runs in the project root and makes its own throwaway worktree, so
 * it stays in plan-free default mode with the access git and vp need. It is
 * created paused so a full-access run never fires before the user reviews it.
 */
export function buildMaintenanceTaskInput(input: {
  readonly preset: MaintenancePreset;
  readonly projectId: ProjectId;
  readonly modelSelection: ModelSelection;
  readonly runtimeMode: ScheduledTaskUpsertInput["runtimeMode"];
}): ScheduledTaskUpsertInput {
  return {
    title: input.preset.title,
    prompt: input.preset.prompt,
    enabled: false,
    schedule: input.preset.schedule,
    projectId: input.projectId,
    threadId: null,
    workspaceStrategy: { type: "root" },
    modelSelection: input.modelSelection,
    runtimeMode: input.runtimeMode,
    interactionMode: "default",
    creationSource: "web",
  };
}

/** A preset counts as scheduled once a task with its title exists in that project. */
export function findScheduledPreset<T extends Pick<ScheduledTask, "title" | "projectId">>(
  tasks: ReadonlyArray<T>,
  preset: MaintenancePreset,
  projectId: ProjectId,
): T | null {
  return tasks.find((task) => task.title === preset.title && task.projectId === projectId) ?? null;
}

interface MaintenanceProjectCandidate {
  readonly id: ProjectId;
  readonly workspaceRoot: string;
  readonly pinnedAt?: string | null | undefined;
  readonly archivedAt?: string | null | undefined;
  readonly isScratch?: true | undefined;
}

function folderName(path: string): string {
  return (
    path
      .replace(/[\\/]+$/, "")
      .split(/[\\/]/)
      .pop()
      ?.toLowerCase() ?? ""
  );
}

/**
 * The project on the target machine to maintain: the clone of the repository the
 * user is looking at when one exists, then a pinned project, then any open one.
 */
export function pickMaintenanceProject<T extends MaintenanceProjectCandidate>(
  projects: ReadonlyArray<T>,
  preferredWorkspaceRoot: string | null,
): T | null {
  const open = projects.filter((project) => project.archivedAt == null && !project.isScratch);
  const preferred = preferredWorkspaceRoot === null ? "" : folderName(preferredWorkspaceRoot);
  return (
    (preferred ? open.find((project) => folderName(project.workspaceRoot) === preferred) : null) ??
    open.find((project) => project.pinnedAt != null) ??
    open[0] ??
    null
  );
}
