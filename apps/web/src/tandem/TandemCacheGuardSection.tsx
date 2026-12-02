import type { EnvironmentThreadShell } from "@t3tools/client-runtime/state/models";
import type { EnvironmentId, ThreadId } from "@t3tools/contracts";
import { useGT } from "gt-react";

import { Button } from "../components/ui/button";
import { useNowMinute } from "../hooks/useNowMinute";
import { useEnvironmentQuery } from "../state/query";
import { useAtomCommand } from "../state/use-atom-command";
import {
  cacheGuardMinutesLeft,
  formatCacheGuardTokens,
  visibleCacheGuardThreads,
} from "./cacheGuard";
import { cacheGuardKeepWarm, cacheGuardRequestHandoff, cacheGuardThreads } from "./cacheGuardState";

/** Agent control rows for one environment's large idle Claude threads whose cache is about to expire. */
export function TandemCacheGuardSection(props: {
  readonly environmentId: EnvironmentId;
  readonly threads: ReadonlyArray<EnvironmentThreadShell>;
  readonly onOpenThread: (threadId: ThreadId) => void;
}) {
  const gt = useGT();
  // Minute ticks are enough for a minutes countdown, and repaint nothing in between.
  const nowMs = Date.parse(`${useNowMinute()}Z`);
  const query = useEnvironmentQuery(
    cacheGuardThreads({ environmentId: props.environmentId, input: {} }),
  );
  const keepWarm = useAtomCommand(cacheGuardKeepWarm);
  const requestHandoff = useAtomCommand(cacheGuardRequestHandoff);
  const list = query.data;
  if (!list?.enabled) return null;
  const visible = visibleCacheGuardThreads(list.threads, nowMs);
  if (visible.length === 0) return null;
  const titles = new Map(
    props.threads
      .filter((thread) => thread.environmentId === props.environmentId)
      .map((thread) => [thread.id, thread.title]),
  );
  const run = (action: "keepWarm" | "handoff", threadId: ThreadId) => {
    const target = { environmentId: props.environmentId, input: { threadId } };
    void (action === "keepWarm" ? keepWarm(target) : requestHandoff(target)).then(query.refresh);
  };

  return (
    <section className="border-border/60 border-t pt-2.5 first:border-t-0 first:pt-0">
      <p className="mb-1 px-0.5 font-medium text-2xs text-muted-foreground uppercase tracking-wide">
        {gt("Cache expiring")}
      </p>
      {visible.map((thread) => {
        const capped = thread.consecutivePings >= thread.maxConsecutivePings;
        return (
          <div key={thread.threadId} className="rounded-md px-1.5 py-1.5 hover:bg-accent">
            <button
              type="button"
              className="block w-full min-w-0 cursor-pointer truncate text-left text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
              onClick={() => props.onOpenThread(thread.threadId)}
            >
              {titles.get(thread.threadId) ?? gt("Untitled thread")}
            </button>
            <div className="mt-1 flex items-center gap-1.5">
              <span className="min-w-0 flex-1 truncate text-2xs text-muted-foreground tabular-nums">
                {gt("{tokens} · {minutes} min left", {
                  tokens: formatCacheGuardTokens(thread.usedTokens),
                  minutes: cacheGuardMinutesLeft(thread.cacheExpiresAt, nowMs),
                })}
              </span>
              <Button
                size="xs"
                variant="outline"
                disabled={capped}
                title={capped ? gt("Ping limit reached. Send a message to keep going.") : undefined}
                onClick={() => run("keepWarm", thread.threadId)}
              >
                {gt("Keep warm")}
              </Button>
              <Button size="xs" variant="outline" onClick={() => run("handoff", thread.threadId)}>
                {gt("Handoff")}
              </Button>
            </div>
          </div>
        );
      })}
    </section>
  );
}
