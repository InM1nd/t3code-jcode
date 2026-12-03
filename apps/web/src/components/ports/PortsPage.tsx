import type { DiscoveredLocalServer, EnvironmentId, ScopedThreadRef } from "@t3tools/contracts";
import { Link } from "@tanstack/react-router";
import { RadioTowerIcon } from "lucide-react";
import { msg } from "gt-react";
import { useState } from "react";

import { resolveExternalServerUrl } from "~/browser/browserTargetResolver";
import { useOpenInSystemBrowser } from "~/browser/useOpenInSystemBrowser";
import { namedClipboardTarget, useCopyToClipboard } from "~/hooks/useCopyToClipboard";
import { m } from "~/i18n/messages";
import { useDiscoveredPortsState } from "~/portDiscoveryState";
import { useEnvironmentThreadRefs, useThreadShell } from "~/state/entities";
import { useEnvironments, usePrimaryEnvironmentId } from "~/state/environments";

import { isElectron } from "../../env";
import { Button } from "../ui/button";
import { Empty, EmptyDescription, EmptyMedia, EmptyTitle } from "../ui/empty";
import { Select, SelectItem, SelectPopup, SelectTrigger, SelectValue } from "../ui/select";
import { SidebarInset } from "../ui/sidebar";
import { toastManager } from "../ui/toast";
import { WorkspaceBreadcrumb, WorkspaceBreadcrumbItem } from "../WorkspaceBreadcrumb";
import { WorkspacePageContainer } from "../WorkspacePageContainer";
import { WorkspacePageHeader } from "../WorkspacePageHeader";
import { LocalDomainsPortControls } from "./LocalDomainsPortControls";
import { PublishedDomainsSection } from "./PublishedDomainsSection";

function PortOwnerCell({
  server,
  threadRefs,
}: {
  server: DiscoveredLocalServer;
  threadRefs: ReadonlyArray<ScopedThreadRef>;
}) {
  // Reactive on purpose: a cold deep-link to /ports can render before thread
  // refs finish bootstrapping, and a one-shot snapshot read would leave the row
  // stuck on the fallback label forever.
  const ownerRef = threadRefs.find((ref) => ref.threadId === server.terminal?.threadId) ?? null;
  const ownerShell = useThreadShell(ownerRef);
  if (!server.terminal) {
    return <span className="text-muted-foreground">Not attributed</span>;
  }
  if (!ownerRef || !ownerShell) {
    return <span className="text-muted-foreground">Another thread</span>;
  }
  return (
    <Link
      to="/$environmentId/$threadId"
      params={{ environmentId: ownerRef.environmentId, threadId: ownerRef.threadId }}
      className="truncate text-foreground hover:underline"
    >
      {ownerShell.title}
    </Link>
  );
}

function PortRow({
  server,
  environmentId,
  threadRefs,
}: {
  server: DiscoveredLocalServer;
  environmentId: EnvironmentId;
  threadRefs: ReadonlyArray<ScopedThreadRef>;
}) {
  const { copyToClipboard } = useCopyToClipboard({ target: namedClipboardTarget("URL") });
  // server.url is localhost from the *environment's* point of view. The system browser has no
  // in-app tunnel, so Open forwards or uses the private address, and refuses otherwise.
  const openInSystemBrowser = useOpenInSystemBrowser(environmentId);
  const externalUrl = resolveExternalServerUrl(environmentId, server.url);
  return (
    <div className="flex flex-wrap items-center gap-3 border-b border-border/60 px-3 py-2 text-sm last:border-b-0">
      <span className="w-36 shrink-0 truncate font-mono text-foreground">
        {server.host}:{server.port}
      </span>
      <span className="w-32 shrink-0 truncate text-muted-foreground">
        {server.processName ?? "Listening"}
      </span>
      <span className="min-w-0 flex-1 truncate">
        <PortOwnerCell server={server} threadRefs={threadRefs} />
      </span>
      <Button
        size="sm"
        variant="outline"
        onClick={() => {
          openInSystemBrowser(server.url).catch((error: unknown) => {
            toastManager.add({
              type: "error",
              title: m(msg("Unable to open in browser")),
              description: error instanceof Error ? error.message : String(error),
            });
          });
        }}
      >
        Open
      </Button>
      <Button size="sm" variant="ghost" onClick={() => copyToClipboard(externalUrl, undefined)}>
        Copy URL
      </Button>
      <LocalDomainsPortControls server={server} environmentId={environmentId} />
    </div>
  );
}

export function PortsPage() {
  const { environments } = useEnvironments();
  const activeEnvironmentId = usePrimaryEnvironmentId();
  const [selectedEnvironmentId, setSelectedEnvironmentId] = useState<EnvironmentId | null>(
    activeEnvironmentId,
  );
  const environmentId =
    selectedEnvironmentId ?? activeEnvironmentId ?? environments[0]?.environmentId ?? null;
  const { servers } = useDiscoveredPortsState(environmentId);
  const threadRefs = useEnvironmentThreadRefs(environmentId);
  const sortedServers = servers.toSorted((a, b) => a.host.localeCompare(b.host) || a.port - b.port);

  const topbarContent = (
    <div className="flex w-full min-w-0 items-center gap-3">
      <WorkspaceBreadcrumb ariaLabel="Dev servers breadcrumb" className="min-w-0">
        <WorkspaceBreadcrumbItem current>
          <h1>Dev servers</h1>
        </WorkspaceBreadcrumbItem>
      </WorkspaceBreadcrumb>
      {environments.length > 1 ? (
        <Select
          value={environmentId ?? undefined}
          onValueChange={(value) => setSelectedEnvironmentId(value as EnvironmentId)}
        >
          <SelectTrigger aria-label="Environment" size="compact" variant="ghost">
            <SelectValue>
              {
                environments.find((environment) => environment.environmentId === environmentId)
                  ?.label
              }
            </SelectValue>
          </SelectTrigger>
          <SelectPopup>
            {environments.map((environment) => (
              <SelectItem key={environment.environmentId} value={environment.environmentId}>
                {environment.label}
              </SelectItem>
            ))}
          </SelectPopup>
        </Select>
      ) : null}
    </div>
  );

  return (
    <SidebarInset className="h-dvh min-h-0 overflow-hidden overscroll-y-none isolate">
      <WorkspacePageHeader electron={isElectron}>{topbarContent}</WorkspacePageHeader>
      <div className="min-h-0 flex-1 overflow-y-auto">
        <WorkspacePageContainer width="wide">
          <div className="flex flex-col gap-6">
            {sortedServers.length === 0 || environmentId === null ? (
              <Empty>
                <EmptyMedia variant="icon">
                  <RadioTowerIcon className="size-4.5 text-muted-foreground" />
                </EmptyMedia>
                <EmptyTitle>No local dev servers</EmptyTitle>
                <EmptyDescription>
                  Run a dev script in a thread's terminal. Detected servers show up here
                  automatically.
                </EmptyDescription>
              </Empty>
            ) : (
              <div className="overflow-hidden rounded-xl border border-border/70 bg-background">
                {sortedServers.map((server) => (
                  <PortRow
                    key={`${server.host}:${server.port}`}
                    server={server}
                    environmentId={environmentId}
                    threadRefs={threadRefs}
                  />
                ))}
              </div>
            )}
            {environmentId ? (
              <PublishedDomainsSection
                environmentId={environmentId}
                activePorts={servers.map((server) => server.port)}
              />
            ) : null}
          </div>
        </WorkspacePageContainer>
      </div>
    </SidebarInset>
  );
}
