import type { CostForensicsReport, EnvironmentId } from "@t3tools/contracts";
import { useGT } from "gt-react";
import { useState } from "react";

import { Badge } from "../components/ui/badge";
import { Button } from "../components/ui/button";
import { RefreshIcon } from "../components/ui/refresh-icon";
import { useEnvironmentQuery } from "../state/query";
import { advisorSharePct, formatUsd, topCostCauses } from "./loadoutForensics";
import { costForensics } from "./loadoutForensicsState";

const pct = (value: number) => `${Math.round(value)}%`;

/**
 * A 7-day `cost-forensics` digest on the Usage page. Nothing runs until the user asks, because
 * the CLI reads a week of local Claude transcripts on the environment's machine.
 */
export function TandemCostForensicsCard(props: {
  readonly environments: ReadonlyArray<{
    readonly environmentId: EnvironmentId;
    readonly label: string;
    readonly canReadDiagnostics: boolean;
  }>;
}) {
  const gt = useGT();
  const readable = props.environments.filter((environment) => environment.canReadDiagnostics);
  if (readable.length === 0) return null;
  return (
    <section className="mt-8 flex flex-col gap-3">
      <h2 className="text-sm font-medium text-foreground">{gt("Cost forensics · last 7 days")}</h2>
      {readable.map((environment) => (
        <EnvironmentDigest
          key={environment.environmentId}
          environmentId={environment.environmentId}
          label={readable.length > 1 ? environment.label : null}
        />
      ))}
    </section>
  );
}

function EnvironmentDigest(props: {
  readonly environmentId: EnvironmentId;
  readonly label: string | null;
}) {
  const gt = useGT();
  const [requested, setRequested] = useState(false);
  const query = useEnvironmentQuery(
    requested ? costForensics({ environmentId: props.environmentId, input: {} }) : null,
  );
  const result = query.error === null ? query.data : null;
  const note = "text-xs text-muted-foreground";

  let body: React.ReactNode;
  if (!requested) {
    body = (
      <p className={note}>
        {gt(
          "Explains where Claude Code spend went: static prefix tax, advisor share, cache cliffs, and context tier jumps.",
        )}
      </p>
    );
  } else if (query.error !== null) {
    body = <p className={note}>{query.error}</p>;
  } else if (result === null) {
    body = <p className={note}>{gt("Analyzing transcripts…")}</p>;
  } else if (!result.available) {
    body = <p className={note}>{gt("cost-forensics is not installed on this machine.")}</p>;
  } else if (result.report === undefined) {
    body = <p className={note}>{gt("cost-forensics failed: {error}", { error: result.error })}</p>;
  } else {
    body = <Digest report={result.report} ratesMismatch={result.ratesMismatch} />;
  }

  return (
    <div className="flex flex-col gap-2">
      <div className="flex items-center gap-2">
        {props.label ? <span className="text-xs text-foreground">{props.label}</span> : null}
        <span className="flex-1" />
        {requested ? (
          <Button
            size="icon-xs"
            variant="ghost"
            aria-label={gt("Refresh cost forensics")}
            disabled={query.isPending}
            onClick={query.refresh}
          >
            <RefreshIcon refreshing={query.isPending} />
          </Button>
        ) : (
          <Button size="xs" variant="outline" onClick={() => setRequested(true)}>
            {gt("Analyze")}
          </Button>
        )}
      </div>
      {body}
    </div>
  );
}

function Digest(props: { readonly report: CostForensicsReport; readonly ratesMismatch: boolean }) {
  const gt = useGT();
  const { summary } = props.report;
  const metrics = [
    { label: gt("Total", { $context: "total cost" }), value: formatUsd(summary.totalCostUsd) },
    {
      label: gt("Executor", { $context: "main agent model cost" }),
      value: formatUsd(summary.executorCostUsd),
    },
    {
      label: gt("Advisor", { $context: "advisor model cost" }),
      value: `${formatUsd(summary.advisorCostUsd)} · ${pct(advisorSharePct(summary))}`,
    },
    { label: gt("Cache hit"), value: pct(summary.cacheHitRate * 100) },
    { label: gt("Sessions"), value: summary.sessionsAnalyzed.toLocaleString() },
  ];
  const causes = topCostCauses(props.report);

  return (
    <div className="flex flex-col gap-4">
      <dl className="grid grid-cols-2 gap-x-6 gap-y-4 py-1 md:grid-cols-5">
        {metrics.map((metric) => (
          <div key={metric.label} className="flex min-w-0 flex-col gap-0.5">
            <dt className="text-xs text-muted-foreground">{metric.label}</dt>
            <dd className="text-base font-medium text-foreground tabular-nums">{metric.value}</dd>
          </div>
        ))}
      </dl>
      {props.ratesMismatch ? (
        <div className="flex items-center gap-2 text-xs text-muted-foreground">
          <Badge variant="warning" size="sm">
            {gt("Rates differ")}
          </Badge>
          {gt("Priced with a different rates file than this server's cached rates.")}
        </div>
      ) : null}
      {causes.length > 0 ? (
        <div className="flex flex-col gap-1">
          <h3 className="text-xs font-medium text-foreground">{gt("Top causes")}</h3>
          <ul className="flex flex-col gap-1 text-xs">
            {causes.map((cause) => (
              <li key={cause.kind} className="flex items-baseline gap-3">
                <span className="min-w-0 flex-1 text-muted-foreground">{cause.title}</span>
                <span className="shrink-0 tabular-nums">
                  {formatUsd(cause.costUsd)} · {pct(cause.shareOfTotalPct)}
                </span>
              </li>
            ))}
          </ul>
        </div>
      ) : null}
      {props.report.recommendations.length > 0 ? (
        <div className="flex flex-col gap-2">
          <h3 className="text-xs font-medium text-foreground">{gt("Recommendations")}</h3>
          <ul className="flex flex-col gap-2 text-xs">
            {props.report.recommendations.map((recommendation) => (
              <li key={recommendation.kind} className="flex flex-col gap-0.5">
                <div className="flex items-baseline gap-3">
                  <span className="min-w-0 flex-1">{recommendation.summary}</span>
                  {recommendation.status === "actionable" ? (
                    <span className="shrink-0 tabular-nums">
                      {formatUsd(recommendation.savingsUsdMin)}–
                      {formatUsd(recommendation.savingsUsdMax)}
                    </span>
                  ) : (
                    <Badge variant="outline" size="sm">
                      {gt("Inconclusive")}
                    </Badge>
                  )}
                </div>
                <p className="text-muted-foreground">
                  {recommendation.status === "actionable"
                    ? gt(
                        "Assumes {ttl} cache TTL, {minTokens}–{maxTokens} token handoffs, advisor {advisor}.",
                        {
                          ttl: recommendation.assumptions.observedTtl,
                          minTokens: (
                            recommendation.assumptions.handoffTokensRange[0] ?? 0
                          ).toLocaleString(),
                          maxTokens: (
                            recommendation.assumptions.handoffTokensRange[1] ?? 0
                          ).toLocaleString(),
                          advisor: recommendation.assumptions.advisorIncluded
                            .map((included) =>
                              included
                                ? gt("on", { $context: "advisor setting" })
                                : gt("off", { $context: "advisor setting" }),
                            )
                            .join("/"),
                        },
                      )
                    : recommendation.reason}
                </p>
              </li>
            ))}
          </ul>
        </div>
      ) : null}
      {props.report.warnings.map((warning) => (
        <p key={warning} className="text-xs text-muted-foreground">
          {warning}
        </p>
      ))}
    </div>
  );
}
