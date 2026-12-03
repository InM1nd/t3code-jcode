import { AuthDiagnosticsReadScope, type EnvironmentId } from "@t3tools/contracts";
import { useGT } from "gt-react";

import { CommandBlock } from "../components/CommandBlock";
import { cn } from "../lib/utils";
import { useEnvironmentQuery } from "../state/query";
import { useEnvironmentScope } from "../state/session";
import { summarizeLoadout } from "./loadoutForensics";
import { loadoutCheck } from "./loadoutForensicsState";

const count = (value: number) => value.toLocaleString();

/**
 * `loadout check` for the thread's workspace, inside the turn usage popover. Mounted only while
 * the popover is open, so the check runs on demand and never in the background.
 */
export function TandemLoadoutSection(props: {
  readonly environmentId: EnvironmentId;
  readonly projectPath: string | undefined;
  readonly prefixBloated: boolean;
}) {
  const gt = useGT();
  const canRead = useEnvironmentScope(props.environmentId, AuthDiagnosticsReadScope);
  const query = useEnvironmentQuery(
    canRead
      ? loadoutCheck({
          environmentId: props.environmentId,
          input: props.projectPath ? { projectPath: props.projectPath } : {},
        })
      : null,
  );
  const result = query.error === null ? query.data : null;
  const note = "text-2xs leading-snug text-muted-foreground";

  if (result === null) {
    return query.isPending ? <p className={note}>{gt("Checking loadout…")}</p> : null;
  }
  if (!result.available) {
    return props.prefixBloated ? (
      <p className={note}>{gt("Install loadout to see what fills this prefix.")}</p>
    ) : null;
  }
  const report = result.report;
  if (report === undefined) {
    return <p className={note}>{gt("Loadout check failed: {error}", { error: result.error })}</p>;
  }

  const summary = summarizeLoadout(report);
  const warning = summary.tone !== "ok";
  const rows: Array<{ label: string; value: string; warning?: boolean }> = [
    {
      label: summary.probed ? gt("Always-on (probed)") : gt("Always-on (estimate)"),
      value:
        report.budgetTokens === null
          ? count(report.estimatedAlwaysOnTokens)
          : `${count(report.estimatedAlwaysOnTokens)} / ${count(report.budgetTokens)}`,
      warning,
    },
  ];
  if (summary.mcpTotal > 0) {
    rows.push(
      summary.brokenMcp.length === 0
        ? { label: "MCP", value: gt("{total}/{total} ok", { total: summary.mcpTotal }) }
        : { label: "MCP", value: summary.brokenMcp.join(", "), warning: true },
    );
  }
  for (const item of summary.topItems) {
    rows.push({ label: item.name, value: count(item.alwaysOnTokens) });
  }
  if (report.drifts.length > 0) {
    rows.push({ label: gt("Drift"), value: count(report.drifts.length), warning: true });
  }
  if (report.secretErrors.length > 0) {
    rows.push({
      label: gt("Secret warnings"),
      value: count(report.secretErrors.length),
      warning: true,
    });
  }

  return (
    <section className="flex flex-col gap-1">
      <h4 className="font-medium text-foreground">
        Loadout · <span className={cn(warning && "text-warning")}>{report.status}</span>
      </h4>
      <dl className="grid grid-cols-[1fr_auto] gap-x-3 gap-y-0.5">
        {rows.map((row) => (
          <div key={row.label} className="contents">
            <dt className={cn("truncate text-muted-foreground", row.warning && "text-warning")}>
              {row.label}
            </dt>
            <dd
              className={cn("text-right tabular-nums", row.warning && "font-medium text-warning")}
            >
              {row.value}
            </dd>
          </div>
        ))}
      </dl>
      {report.warnings[0] ? <p className={note}>{report.warnings[0]}</p> : null}
      {summary.needsPlan ? (
        <CommandBlock command="loadout plan" className="px-2 py-1 text-xs" />
      ) : null}
    </section>
  );
}
