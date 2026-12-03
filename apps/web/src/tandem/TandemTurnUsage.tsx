import { LightbulbIcon, TriangleAlertIcon, ZapIcon } from "lucide-react";

import { Popover, PopoverPopup, PopoverTrigger } from "../components/ui/popover";
import type { EnvironmentId } from "@t3tools/contracts";

import { cn } from "../lib/utils";
import { TandemLoadoutSection } from "./TandemLoadoutSection";
import {
  formatTurnUsageDetail,
  formatTurnUsageLabel,
  turnUsageBreakdown,
  type TandemTurnUsage as TandemTurnUsageValue,
} from "./turnUsage";

export function TandemTurnUsage({
  usage,
  environmentId,
  projectPath,
}: {
  usage: TandemTurnUsageValue | undefined;
  environmentId?: EnvironmentId;
  projectPath?: string | undefined;
}) {
  if (!usage) return null;
  const bloated = usage.prefix?.bloated === true;
  return (
    <Popover>
      <PopoverTrigger
        openOnHover
        delay={300}
        render={
          <button
            type="button"
            aria-label={formatTurnUsageDetail(usage)}
            className="inline-flex cursor-default items-center rounded-sm text-muted-foreground outline-none hover:text-foreground focus-visible:ring-1 focus-visible:ring-ring focus-visible:ring-inset"
          />
        }
      >
        <ZapIcon aria-hidden className="mr-1 size-3" />
        {formatTurnUsageLabel(usage)}
        {usage.advisor ? <LightbulbIcon aria-hidden className="ml-1 size-3" /> : null}
        {bloated ? <TriangleAlertIcon aria-hidden className="ml-1 size-3 text-warning" /> : null}
      </PopoverTrigger>
      <PopoverPopup side="top" width="sm" padding="compact">
        <TurnUsageBreakdown usage={usage}>
          {environmentId && usage.prefix ? (
            <TandemLoadoutSection
              environmentId={environmentId}
              projectPath={projectPath}
              prefixBloated={bloated}
            />
          ) : null}
        </TurnUsageBreakdown>
      </PopoverPopup>
    </Popover>
  );
}

function TurnUsageBreakdown({
  usage,
  children,
}: {
  usage: TandemTurnUsageValue;
  children?: React.ReactNode;
}) {
  return (
    <div className="flex flex-col gap-2.5 text-xs">
      {turnUsageBreakdown(usage).map((section) => (
        <section key={section.title} className="flex flex-col gap-1">
          <h4 className="font-medium text-foreground">{section.title}</h4>
          {section.rows.length > 0 ? (
            <dl className="grid grid-cols-[1fr_auto] gap-x-3 gap-y-0.5">
              {section.rows.map((row) => (
                <div key={row.label} className="contents">
                  <dt
                    className={cn(
                      "text-muted-foreground",
                      row.tone === "warning" && "text-warning",
                    )}
                  >
                    {row.label}
                  </dt>
                  <dd
                    className={cn(
                      "text-right tabular-nums",
                      row.tone === "warning" && "font-medium text-warning",
                    )}
                  >
                    {row.value}
                  </dd>
                </div>
              ))}
            </dl>
          ) : null}
          {section.note ? (
            <p className="text-2xs leading-snug text-muted-foreground">{section.note}</p>
          ) : null}
        </section>
      ))}
      {children}
    </div>
  );
}
