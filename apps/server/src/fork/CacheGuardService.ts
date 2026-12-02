/**
 * Fork: before a large idle Claude thread's prompt cache expires, warns, warm-pings, or asks for a
 * handoff. Timers and ping counts live in memory, like upstream idle compaction, so a restart
 * forgets a thread until its next run completes.
 */
import {
  CacheGuardError,
  CommandId,
  MessageId,
  resolveIdleCompaction,
  resolveProjectProviderInstanceEnabled,
  type CacheGuardList,
  type CacheGuardThread,
  type ProviderInstanceId,
  type RunId,
  type ServerSettings,
  type ThreadId,
} from "@t3tools/contracts";
import * as Context from "effect/Context";
import * as DateTime from "effect/DateTime";
import * as Duration from "effect/Duration";
import * as Effect from "effect/Effect";
import * as FiberMap from "effect/FiberMap";
import * as Layer from "effect/Layer";
import * as Stream from "effect/Stream";

import * as Orchestrator from "../orchestration-v2/Orchestrator.ts";
import * as ProjectionStore from "../orchestration-v2/ProjectionStore.ts";
import { forkParked } from "../serverActivation.ts";
import * as ServerSettingsService from "../serverSettings.ts";
import {
  CACHE_GUARD_HANDOFF_TEXT,
  CACHE_GUARD_PING_TEXT,
  cacheGuardAutoAction,
  cacheGuardMessageId,
  cacheGuardRunKind,
  cacheGuardWindow,
  nextConsecutivePings,
} from "./cacheGuard.ts";

export class CacheGuardService extends Context.Service<
  CacheGuardService,
  {
    readonly list: () => Effect.Effect<CacheGuardList, CacheGuardError>;
    readonly keepWarm: (threadId: ThreadId) => Effect.Effect<CacheGuardThread, CacheGuardError>;
    readonly requestHandoff: (
      threadId: ThreadId,
    ) => Effect.Effect<{ readonly threadId: ThreadId }, CacheGuardError>;
  }
>()("t3/fork/CacheGuardService") {}

const upstreamCompactsBeforeExpiry = (settings: ServerSettings, instanceId: ProviderInstanceId) =>
  resolveIdleCompaction(settings, instanceId) === "beforeCacheExpires";

export const make = Effect.gen(function* () {
  const orchestrator = yield* Orchestrator.OrchestratorV2;
  const projections = yield* ProjectionStore.ProjectionStoreV2;
  const serverSettings = yield* ServerSettingsService.ServerSettingsService;

  // Latest completed run per thread seen since boot: the candidates `list` checks.
  const watched = new Map<ThreadId, RunId>();
  const pings = new Map<ThreadId, number>();

  const load = Effect.fn("CacheGuardService.load")(function* (
    threadId: ThreadId,
    completedRunId: RunId,
  ) {
    let runId = completedRunId;
    // A second pass when a later run completed than the one we were told about.
    for (let pass = 0; pass < 2; pass++) {
      const settings = yield* serverSettings.getSettings;
      const thread = yield* projections.getThread(threadId);
      const activeProviderThreadIds =
        thread.activeProviderThreadId === null ? [] : [thread.activeProviderThreadId];
      const records = yield* projections.getThreadRecords(
        threadId,
        [
          "runs",
          "messages",
          "providerThreads",
          "providerTurns",
          "runtimeRequests",
          "turnItems",
          "contextTransfers",
        ],
        {
          messageRunIds: [runId],
          turnItemStatuses: ["pending", "running", "waiting"],
          runStatuses: ["preparing", "starting", "running", "rolled_back"],
          includeLatestRun: true,
          providerThreadIds: activeProviderThreadIds,
          providerTurnThreadIds: activeProviderThreadIds,
          latestProviderTurnUsageOnly: true,
          runtimeRequestStatuses: ["pending"],
          contextTransferStatuses: ["pending"],
        },
      );
      const latestRun = records.runs
        .filter((run) => run.status !== "cancelled" || run.startedAt !== null)
        .reduce<(typeof records.runs)[number] | undefined>(
          (latest, run) => (latest === undefined || run.ordinal > latest.ordinal ? run : latest),
          undefined,
        );
      if (latestRun?.status === "completed" && latestRun.id !== runId) {
        runId = latestRun.id;
        continue;
      }
      const message = records.messages.find(
        (candidate) => candidate.id === latestRun?.userMessageId,
      );
      const nowMs = DateTime.toEpochMillis(yield* DateTime.now);
      const providerEnabled = resolveProjectProviderInstanceEnabled(
        settings,
        records.thread.projectId,
        records.thread.providerInstanceId,
      );
      const window = providerEnabled
        ? cacheGuardWindow(records, nowMs, settings.cacheGuard.minContextTokens)
        : null;
      return {
        settings,
        runId,
        nowMs,
        providerInstanceId: records.thread.providerInstanceId,
        runKind: message === undefined ? ("other" as const) : cacheGuardRunKind(message),
        window: window?.runId === runId ? window : null,
      };
    }
    return null;
  });

  const entry = (
    threadId: ThreadId,
    settings: ServerSettings,
    window: { readonly endMs: number; readonly usedTokens: number },
  ): CacheGuardThread => ({
    threadId,
    usedTokens: window.usedTokens,
    cacheExpiresAt: DateTime.formatIso(DateTime.makeUnsafe(window.endMs)),
    consecutivePings: pings.get(threadId) ?? 0,
    maxConsecutivePings: settings.cacheGuard.maxConsecutivePings,
  });

  const send = Effect.fn("CacheGuardService.send")(function* (
    kind: "ping" | "handoff",
    threadId: ThreadId,
    runId: RunId,
  ) {
    const id = cacheGuardMessageId(kind, threadId, runId);
    yield* orchestrator.dispatch({
      type: "message.dispatch",
      // One ping or handoff per completed run, whether automatic or clicked.
      commandId: CommandId.make(`server:${id}`),
      messageId: MessageId.make(id),
      threadId,
      text: kind === "ping" ? CACHE_GUARD_PING_TEXT : CACHE_GUARD_HANDOFF_TEXT,
      attachments: [],
      createdBy: "agent",
      creationSource: "server",
      dispatchMode: { type: "start_immediately" },
    });
    if (kind === "ping") pings.set(threadId, (pings.get(threadId) ?? 0) + 1);
  });

  const guardWhenDue = Effect.fn("CacheGuardService.guardWhenDue")(
    function* (threadId: ThreadId, completedRunId: RunId) {
      let runId = completedRunId;
      while (true) {
        // Off costs nothing: no reads per completed run.
        if (!(yield* serverSettings.getSettings).cacheGuard.enabled) return;
        const state = yield* load(threadId, runId);
        if (state === null) return;
        runId = state.runId;
        watched.set(threadId, runId);
        pings.set(threadId, nextConsecutivePings(pings.get(threadId) ?? 0, state.runKind));
        if (state.window === null) return;
        const action = cacheGuardAutoAction({
          settings: state.settings.cacheGuard,
          upstreamCompactsBeforeExpiry: upstreamCompactsBeforeExpiry(
            state.settings,
            state.providerInstanceId,
          ),
          consecutivePings: pings.get(threadId) ?? 0,
          latestRunKind: state.runKind,
        });
        if (action === "none") return;
        if (state.nowMs < state.window.startMs) {
          yield* Effect.sleep(Duration.millis(state.window.startMs - state.nowMs));
          continue;
        }
        yield* send(action, threadId, runId);
        return;
      }
    },
    (effect, threadId) =>
      effect.pipe(
        Effect.catch((cause) => Effect.logWarning("cache guard skipped", { threadId, cause })),
      ),
  );

  const failure = (message: string) => new CacheGuardError({ message });

  const list: CacheGuardService["Service"]["list"] = Effect.fn("CacheGuardService.list")(
    function* () {
      const settings = yield* serverSettings.getSettings.pipe(
        Effect.mapError(() => failure("Could not read settings.")),
      );
      const threads: CacheGuardThread[] = [];
      if (settings.cacheGuard.enabled) {
        for (const [threadId, runId] of watched) {
          const state = yield* load(threadId, runId).pipe(Effect.orElseSucceed(() => null));
          if (state?.window == null) {
            watched.delete(threadId);
            continue;
          }
          threads.push(entry(threadId, state.settings, state.window));
        }
      }
      threads.sort(
        (left, right) => Date.parse(left.cacheExpiresAt) - Date.parse(right.cacheExpiresAt),
      );
      return { enabled: settings.cacheGuard.enabled, mode: settings.cacheGuard.mode, threads };
    },
  );

  const manual = Effect.fn("CacheGuardService.manual")(function* (
    kind: "ping" | "handoff",
    threadId: ThreadId,
  ) {
    const runId = watched.get(threadId);
    if (runId === undefined) return yield* failure("This thread is not being watched.");
    const state = yield* load(threadId, runId).pipe(
      Effect.mapError(() => failure("Could not read the thread.")),
    );
    if (state?.window == null) {
      return yield* failure("This thread is no longer idle with a warm cache.");
    }
    const count = pings.get(threadId) ?? 0;
    if (kind === "ping" && count >= state.settings.cacheGuard.maxConsecutivePings) {
      return yield* failure("Ping limit reached. Send a message to keep working in this thread.");
    }
    yield* send(kind, threadId, state.runId).pipe(
      Effect.mapError(() => failure("Could not send the message.")),
    );
    return entry(threadId, state.settings, state.window);
  });

  const start = Effect.gen(function* () {
    // Keyed by thread: a newer completed run replaces the waiting timer.
    const timers = yield* FiberMap.make<ThreadId>();
    yield* forkParked(
      Stream.runForEach(orchestrator.streamDomainEvents, (event) =>
        event.type === "run.updated" && event.payload.status === "completed"
          ? FiberMap.run(timers, event.threadId, guardWhenDue(event.threadId, event.payload.id))
          : Effect.void,
      ),
    );
  });
  yield* start;

  return CacheGuardService.of({
    list,
    keepWarm: Effect.fn("CacheGuardService.keepWarm")(function* (threadId: ThreadId) {
      return yield* manual("ping", threadId);
    }),
    requestHandoff: Effect.fn("CacheGuardService.requestHandoff")(function* (threadId: ThreadId) {
      yield* manual("handoff", threadId);
      return { threadId };
    }),
  });
});

export const layer = Layer.effect(CacheGuardService, make);
