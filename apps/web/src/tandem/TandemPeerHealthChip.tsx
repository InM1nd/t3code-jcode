import { useAtomValue } from "@effect/atom-react";
import {
  isAtomCommandInterrupted,
  squashAtomCommandFailure,
} from "@t3tools/client-runtime/state/runtime";
import { clampManagedRuntimeMode, type EnvironmentId } from "@t3tools/contracts";
import { Link } from "@tanstack/react-router";
import { WrenchIcon } from "lucide-react";
import { useState } from "react";

import { scheduledTaskDefaultModel } from "../components/settings/scheduledTasksSettings.logic";
import { Button } from "../components/ui/button";
import { RefreshIcon } from "../components/ui/refresh-icon";
import { stackedThreadToast, toastManager } from "../components/ui/toast";
import { useEnvironmentSettings } from "../hooks/useSettings";
import { providerInstanceEntriesFor } from "../providerInstances";
import { useProjects } from "../state/entities";
import { useEnvironments, type EnvironmentPresentation } from "../state/environments";
import { peerHealth } from "../state/peerHealth";
import { useEnvironmentQuery } from "../state/query";
import { EMPTY_SERVER_PROVIDERS, serverEnvironment } from "../state/server";
import { useAtomCommand } from "../state/use-atom-command";
import {
  MAINTENANCE_PRESETS,
  buildMaintenanceTaskInput,
  findScheduledPreset,
  pickMaintenanceProject,
  type MaintenancePreset,
} from "./maintenancePresets";
import {
  PEER_HEALTH_STATUS_LABELS,
  classifyPeerHealth,
  formatUptime,
  summarizePeerHealth,
  type PeerHealthStatus,
} from "./peerHealth";

const STATUS_DOT: Record<PeerHealthStatus, string> = {
  healthy: "bg-emerald-500",
  busy: "bg-sky-500",
  highLoad: "bg-amber-500",
  offline: "bg-muted-foreground/40",
};

function MaintenancePresetRow(props: {
  readonly environmentId: EnvironmentId;
  readonly environment: EnvironmentPresentation;
  readonly preset: MaintenancePreset;
  readonly preferredWorkspaceRoot: string | null;
}) {
  const projects = useProjects().filter((project) => project.environmentId === props.environmentId);
  const project = pickMaintenanceProject(projects, props.preferredWorkspaceRoot);
  const settings = useEnvironmentSettings(props.environmentId);
  const providers =
    useAtomValue(serverEnvironment.providersValueAtom(props.environmentId)) ??
    EMPTY_SERVER_PROVIDERS;
  const model = scheduledTaskDefaultModel(
    settings,
    project,
    providerInstanceEntriesFor(providers, settings, project?.id ?? null),
  );
  const tasks = useEnvironmentQuery(
    serverEnvironment.scheduledTasksLive({ environmentId: props.environmentId, input: {} }),
  );
  const canOperate = useAtomValue(
    serverEnvironment.upsertScheduledTask.permissionAtom(props.environmentId),
  );
  const upsert = useAtomCommand(serverEnvironment.upsertScheduledTask, {
    label: "maintenance preset schedule",
  });
  const [saving, setSaving] = useState(false);
  const existing =
    project && tasks.data ? findScheduledPreset(tasks.data.tasks, props.preset, project.id) : null;
  const blocker = !project
    ? "No project on this machine"
    : !model
      ? "No available model"
      : !canOperate
        ? "Read-only access"
        : null;

  const schedule = async () => {
    if (!project || !model || saving) return;
    setSaving(true);
    const result = await upsert({
      environmentId: props.environmentId,
      input: buildMaintenanceTaskInput({
        preset: props.preset,
        projectId: project.id,
        modelSelection: model,
        runtimeMode:
          clampManagedRuntimeMode(props.environment.serverConfig?.managedPolicy, "full-access") ??
          "full-access",
      }),
    });
    setSaving(false);
    if (result._tag === "Failure" && !isAtomCommandInterrupted(result)) {
      toastManager.add(
        stackedThreadToast({
          type: "error",
          title: "Could not schedule maintenance",
          description: String(squashAtomCommandFailure(result)),
        }),
      );
    }
  };

  return (
    <li className="flex items-center gap-2 py-1">
      <div className="min-w-0 flex-1">
        <div className="truncate text-xs">{props.preset.title}</div>
        <div className="truncate text-3xs text-muted-foreground">
          {props.preset.cadence}
          {project ? ` · ${project.title}` : ""}
          {blocker && !existing ? ` · ${blocker}` : ""}
        </div>
      </div>
      {existing ? (
        <span className="shrink-0 text-3xs font-medium uppercase tracking-wide text-muted-foreground">
          {existing.enabled ? "Scheduled" : "Paused"}
        </span>
      ) : (
        <Button
          size="micro"
          variant="outline"
          disabled={blocker !== null || saving || tasks.data === null}
          title="Adds it paused. Review and enable it in Scheduled tasks."
          onClick={() => void schedule()}
        >
          Schedule
        </Button>
      )}
    </li>
  );
}

function PeerHealthRow(props: {
  readonly environment: EnvironmentPresentation;
  readonly preferredWorkspaceRoot: string | null;
}) {
  const { environment } = props;
  const connected = environment.connection.phase === "connected";
  const query = useEnvironmentQuery(
    connected ? peerHealth({ environmentId: environment.environmentId, input: {} }) : null,
  );
  const [maintenanceOpen, setMaintenanceOpen] = useState(false);
  const snapshot = query.error === null ? query.data : null;
  const status = classifyPeerHealth(snapshot, connected);

  return (
    <li className="px-1.5 py-1">
      <div className="flex items-center gap-2">
        <span aria-hidden className={`size-2 shrink-0 rounded-full ${STATUS_DOT[status]}`} />
        <span className="min-w-0 flex-1 truncate text-xs">{environment.label}</span>
        <span className="shrink-0 text-3xs font-medium uppercase tracking-wide text-muted-foreground">
          {PEER_HEALTH_STATUS_LABELS[status]}
        </span>
        <Button
          size="icon-tiny"
          variant="ghost"
          aria-label="Refresh health"
          disabled={!connected || query.isPending}
          onClick={query.refresh}
        >
          <RefreshIcon refreshing={query.isPending} />
        </Button>
        <Button
          size="icon-tiny"
          variant="ghost"
          aria-label="Maintenance schedules"
          aria-expanded={maintenanceOpen}
          disabled={!connected}
          onClick={() => setMaintenanceOpen((open) => !open)}
        >
          <WrenchIcon />
        </Button>
      </div>
      {snapshot ? (
        <div className="ml-4 truncate text-3xs tabular-nums text-muted-foreground">
          {snapshot.hostname} · {summarizePeerHealth(snapshot)} · up{" "}
          {formatUptime(snapshot.uptimeSeconds)}
        </div>
      ) : query.error && connected ? (
        <div className="ml-4 truncate text-3xs text-muted-foreground">
          Health unavailable on this server version
        </div>
      ) : null}
      {maintenanceOpen && connected ? (
        <div className="ml-4 mt-1 border-l pl-2">
          <ul>
            {MAINTENANCE_PRESETS.map((preset) => (
              <MaintenancePresetRow
                key={preset.id}
                environmentId={environment.environmentId}
                environment={environment}
                preset={preset}
                preferredWorkspaceRoot={props.preferredWorkspaceRoot}
              />
            ))}
          </ul>
          <Link
            to="/settings/scheduled-tasks"
            className="text-3xs text-muted-foreground underline-offset-2 hover:underline"
          >
            Edit, pause, or remove in Scheduled tasks
          </Link>
        </div>
      ) : null}
    </li>
  );
}

/** Health of every machine this client connects to, read only while the strip is mounted. */
export function TandemPeerHealthChip(props: { readonly preferredWorkspaceRoot: string | null }) {
  const { environments } = useEnvironments();
  if (environments.length === 0) return null;
  return (
    <div className="mb-2 border-b pb-2">
      <div className="px-1.5 text-3xs font-medium uppercase tracking-wide text-muted-foreground">
        Machines
      </div>
      <ul className="flex flex-col">
        {environments.map((environment) => (
          <PeerHealthRow
            key={environment.environmentId}
            environment={environment}
            preferredWorkspaceRoot={props.preferredWorkspaceRoot}
          />
        ))}
      </ul>
    </div>
  );
}
