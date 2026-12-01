import { scopeProjectRef } from "@t3tools/client-runtime/environment";
import type { EnvironmentId, ProjectId } from "@t3tools/contracts";
import { useState } from "react";

import { ProjectBoardPanel } from "../components/ProjectBoardPanel";
import type { ComposerThreadTarget } from "../composerDraftStore";
import { useLogicalProjectEnvironments } from "../hooks/useLogicalProjectEnvironments";
import { useProject } from "../state/entities";
import { boardEnvironments, resolveBoardSource } from "./hybridBoard";

/** The board beside a chat: the primary machine's board when this project also lives there. */
export function TandemBoardSurface(props: {
  readonly environmentId: EnvironmentId;
  readonly projectId: ProjectId;
  readonly composerTarget: ComposerThreadTarget;
}) {
  const project = useProject(scopeProjectRef(props.environmentId, props.projectId));
  const environments = boardEnvironments(useLogicalProjectEnvironments(project, false));
  const [preferLocal, setPreferLocal] = useState(false);
  const source = resolveBoardSource({
    currentEnvironmentId: props.environmentId,
    currentProjectId: props.projectId,
    environments,
    preferLocal,
  });
  const shared = source.shared;
  const boardLabel =
    environments.find((environment) => environment.environmentId === source.environmentId)?.label ??
    "other machine's";

  return (
    <ProjectBoardPanel
      key={source.environmentId}
      environmentId={source.environmentId}
      projectId={source.projectId}
      composerTarget={props.composerTarget}
      composerEnvironmentId={props.environmentId}
      boardLabel={boardLabel}
      startTargets={environments}
      source={
        shared ? (
          <span className="flex min-w-0 items-center gap-1.5 text-3xs">
            <span className="truncate rounded bg-muted px-1.5 py-px font-medium text-muted-foreground">
              {shared.showingPrimary ? `From ${shared.primary.label}` : "This machine"}
            </span>
            <button
              type="button"
              className="shrink-0 cursor-pointer text-muted-foreground hover:text-foreground"
              onClick={() => setPreferLocal(shared.showingPrimary)}
            >
              {shared.showingPrimary ? "View local" : `View ${shared.primary.label}`}
            </button>
          </span>
        ) : null
      }
    />
  );
}
