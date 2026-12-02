import {
  isAtomCommandInterrupted,
  squashAtomCommandFailure,
} from "@t3tools/client-runtime/state/runtime";
import type { EnvironmentId, ProjectId, ThreadId } from "@t3tools/contracts";
import { useState } from "react";

import { Button } from "../components/ui/button";
import { useProjects, useThreadShells } from "../state/entities";
import { useEnvironmentIdentities } from "../state/environments";
import { useAtomCommand } from "../state/use-atom-command";
import {
  describeWipSyncFailure,
  makeOffloadBranchName,
  selectWipSyncPeers,
  type WipSyncPullCandidate,
  type WipSyncTarget,
} from "./wipSync";
import { wipSyncCommands } from "./wipSyncState";

type Status =
  | { readonly kind: "idle" }
  | { readonly kind: "busy"; readonly message: string }
  | { readonly kind: "done"; readonly message: string }
  | { readonly kind: "error"; readonly message: string };

interface Offloaded {
  readonly target: WipSyncTarget;
  readonly worktreePath: string;
  readonly branch: string;
}

/**
 * Moves this checkout's uncommitted work to the same project on another environment, and
 * pulls a remote worktree's result back. Renders nothing for a project on one environment.
 */
export function TandemWipSyncActions(props: {
  readonly environmentId: EnvironmentId;
  readonly projectId: ProjectId;
  readonly threadId: ThreadId;
}) {
  const projects = useProjects();
  const threads = useThreadShells();
  const environments = useEnvironmentIdentities();
  const exportWip = useAtomCommand(wipSyncCommands.export, { reportFailure: false });
  const exportBranchDiff = useAtomCommand(wipSyncCommands.exportBranchDiff, {
    reportFailure: false,
  });
  const applyToWorktree = useAtomCommand(wipSyncCommands.applyToWorktree, {
    reportFailure: false,
  });
  const applyPatch = useAtomCommand(wipSyncCommands.applyPatch, { reportFailure: false });
  const [status, setStatus] = useState<Status>({ kind: "idle" });
  const [offloaded, setOffloaded] = useState<Offloaded | null>(null);

  const labels = new Map(environments.map((env) => [env.environmentId, env.label] as const));
  const { targets, pullCandidates } = selectWipSyncPeers({
    projects,
    threads,
    environmentId: props.environmentId,
    projectId: props.projectId,
    resolveLabel: (environmentId) => labels.get(environmentId) ?? null,
  });
  if (targets.length === 0) return null;

  const thread = threads.find(
    (candidate) =>
      candidate.environmentId === props.environmentId && candidate.id === props.threadId,
  );
  const localWorkspace = thread?.worktreePath ?? undefined;
  const localInput = {
    projectId: props.projectId,
    ...(localWorkspace === undefined ? {} : { workspacePath: localWorkspace }),
  };
  const busy = status.kind === "busy";

  const failed = (result: Parameters<typeof isAtomCommandInterrupted>[0]) => {
    if (isAtomCommandInterrupted(result)) {
      setStatus({ kind: "idle" });
      return;
    }
    if (result._tag === "Failure") {
      setStatus({
        kind: "error",
        message: describeWipSyncFailure(squashAtomCommandFailure(result)),
      });
    }
  };

  const offload = async (target: WipSyncTarget) => {
    setStatus({ kind: "busy", message: `Exporting local work…` });
    const exported = await exportWip({ environmentId: props.environmentId, input: localInput });
    if (exported._tag === "Failure") return failed(exported);
    const snapshot = exported.value;
    if (snapshot.patch === "" && snapshot.untrackedFiles.length === 0) {
      setStatus({ kind: "done", message: "Nothing to offload: this checkout has no changes." });
      return;
    }
    setStatus({ kind: "busy", message: `Creating a worktree on ${target.label}…` });
    const applied = await applyToWorktree({
      environmentId: target.environmentId,
      input: {
        projectId: target.projectId,
        baseCommit: snapshot.baseCommit,
        branchName: makeOffloadBranchName(new Date(), snapshot.branch),
        patch: snapshot.patch,
        untrackedFiles: snapshot.untrackedFiles,
      },
    });
    if (applied._tag === "Failure") return failed(applied);
    setOffloaded({
      target,
      worktreePath: applied.value.worktreePath,
      branch: applied.value.branch,
    });
    setStatus({
      kind: "done",
      message: `Ready on ${target.label}: ${applied.value.branch} (${applied.value.appliedFilesCount} files) at ${applied.value.worktreePath}`,
    });
  };

  const pull = async (
    source: Pick<WipSyncPullCandidate, "environmentId" | "projectId" | "worktreePath" | "label">,
  ) => {
    setStatus({ kind: "busy", message: `Exporting the result from ${source.label}…` });
    const exported = await exportBranchDiff({
      environmentId: source.environmentId,
      input: { projectId: source.projectId, workspacePath: source.worktreePath },
    });
    if (exported._tag === "Failure") return failed(exported);
    const snapshot = exported.value;
    if (snapshot.patch === "" && snapshot.untrackedFiles.length === 0) {
      setStatus({ kind: "done", message: "Nothing to pull: the remote worktree has no changes." });
      return;
    }
    setStatus({ kind: "busy", message: "Applying to the local checkout…" });
    const applied = await applyPatch({
      environmentId: props.environmentId,
      input: { ...localInput, patch: snapshot.patch, untrackedFiles: snapshot.untrackedFiles },
    });
    if (applied._tag === "Failure") return failed(applied);
    setStatus({
      kind: "done",
      message: `Pulled ${applied.value.appliedFilesCount} files into ${applied.value.workspacePath}`,
    });
  };

  const pullSources = [
    ...(offloaded
      ? [
          {
            key: `offloaded:${offloaded.worktreePath}`,
            title: offloaded.branch,
            source: { ...offloaded.target, worktreePath: offloaded.worktreePath },
          },
        ]
      : []),
    ...pullCandidates
      .filter((candidate) => candidate.worktreePath !== offloaded?.worktreePath)
      .map((candidate) => ({
        key: `${candidate.environmentId}:${candidate.threadId}`,
        title: candidate.title,
        source: candidate,
      })),
  ];

  return (
    <div className="mb-2 border-b px-1.5 pb-2">
      <div className="mb-1 text-sm">Move work between machines</div>
      <div className="flex flex-wrap gap-1.5">
        {targets.map((target) => (
          <Button
            key={`${target.environmentId}:${target.projectId}`}
            size="xs"
            variant="outline"
            disabled={busy}
            onClick={() => void offload(target)}
          >
            Offload WIP → {target.label}
          </Button>
        ))}
      </div>
      {pullSources.length > 0 ? (
        <ul className="mt-2 flex flex-col gap-1">
          {pullSources.map((entry) => (
            <li key={entry.key} className="flex items-center gap-2">
              <span className="min-w-0 flex-1 truncate text-xs text-muted-foreground">
                {entry.source.label} · {entry.title}
              </span>
              <Button
                size="xs"
                variant="ghost"
                disabled={busy}
                onClick={() => void pull(entry.source)}
              >
                Pull result to local
              </Button>
            </li>
          ))}
        </ul>
      ) : null}
      {status.kind === "idle" ? null : (
        <p
          role={status.kind === "error" ? "alert" : "status"}
          className={
            status.kind === "error"
              ? "mt-1.5 whitespace-pre-wrap break-words text-xs text-destructive"
              : "mt-1.5 break-words text-xs text-muted-foreground"
          }
        >
          {status.message}
        </p>
      )}
    </div>
  );
}
