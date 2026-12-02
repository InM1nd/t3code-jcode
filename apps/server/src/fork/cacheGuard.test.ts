import { describe, expect, it } from "@effect/vitest";
import {
  type CacheGuardError,
  CacheGuardSettings,
  DEFAULT_SERVER_SETTINGS,
  EventId,
  MessageId,
  NodeId,
  type OrchestrationV2ThreadProjection,
  ProjectId,
  ProviderDriverKind,
  ProviderInstanceId,
  ProviderThreadId,
  ProviderTurnId,
  RunId,
  ThreadId,
} from "@t3tools/contracts";
import * as DateTime from "effect/DateTime";
import * as Deferred from "effect/Deferred";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Schema from "effect/Schema";
import * as Stream from "effect/Stream";
import * as TestClock from "effect/testing/TestClock";

import * as Orchestrator from "../orchestration-v2/Orchestrator.ts";
import * as ProjectionStore from "../orchestration-v2/ProjectionStore.ts";
import * as ServerSettings from "../serverSettings.ts";
import {
  CACHE_GUARD_PING_TEXT,
  cacheGuardAutoAction,
  cacheGuardRunKind,
  cacheGuardWindow,
  nextConsecutivePings,
} from "./cacheGuard.ts";
import * as CacheGuardService from "./CacheGuardService.ts";

const NOW_MS = Date.parse("2026-10-19T12:00:00.000Z");
const MINUTE_MS = 60_000;
const at = (offset = 0) => DateTime.makeUnsafe(NOW_MS + offset);
const threadId = ThreadId.make("big-thread");
const runId = RunId.make("run-1");
const instanceId = ProviderInstanceId.make("claudeAgent");
const providerThreadId = ProviderThreadId.make("provider-thread");
const messageId = MessageId.make("message-1");
const nodeId = NodeId.make("root-node");
const modelSelection = { instanceId, model: "claude-opus-5-5" };
const defaults = Schema.decodeSync(CacheGuardSettings)({});

function projection(
  usage: { readonly usedTokens?: number; readonly cacheExpiresInMs?: number } = {},
): OrchestrationV2ThreadProjection {
  return {
    thread: {
      id: threadId,
      projectId: ProjectId.make("project"),
      title: "Big thread",
      createdBy: "user",
      creationSource: "web",
      providerInstanceId: instanceId,
      modelSelection,
      runtimeMode: "full-access",
      interactionMode: "default",
      branch: null,
      worktreePath: null,
      activeProviderThreadId: providerThreadId,
      lineage: { rootThreadId: threadId, parentThreadId: null, relationshipToParent: null },
      forkedFrom: null,
      createdAt: at(-MINUTE_MS),
      updatedAt: at(),
      archivedAt: null,
      settledOverride: null,
      settledAt: null,
      lastVisitedAt: at(),
      deletedAt: null,
    },
    runs: [
      {
        id: runId,
        threadId,
        ordinal: 1,
        providerInstanceId: instanceId,
        modelSelection,
        providerThreadId,
        userMessageId: messageId,
        rootNodeId: nodeId,
        activeAttemptId: null,
        status: "completed",
        requestedAt: at(-MINUTE_MS),
        startedAt: at(-MINUTE_MS),
        completedAt: at(),
        checkpointId: null,
        contextHandoffId: null,
      },
    ],
    messages: [
      {
        id: messageId,
        threadId,
        runId,
        nodeId,
        role: "user",
        text: "Refactor the parser",
        attachments: [],
        streaming: false,
        createdBy: "user",
        creationSource: "web",
        createdAt: at(-MINUTE_MS),
        updatedAt: at(-MINUTE_MS),
      },
    ],
    providerThreads: [
      {
        id: providerThreadId,
        driver: ProviderDriverKind.make("claudeAgent"),
        providerInstanceId: instanceId,
        providerSessionId: null,
        appThreadId: threadId,
        ownerNodeId: nodeId,
        nativeThreadRef: null,
        nativeConversationHeadRef: null,
        status: "idle",
        firstRunOrdinal: 1,
        lastRunOrdinal: 1,
        handoffIds: [],
        forkedFrom: null,
        pendingBackgroundTasks: [],
        createdAt: at(-MINUTE_MS),
        updatedAt: at(),
      },
    ],
    providerTurns: [
      {
        id: ProviderTurnId.make("provider-turn-1"),
        providerThreadId,
        nodeId,
        runAttemptId: null,
        nativeTurnRef: null,
        ordinal: 1,
        status: "completed",
        startedAt: at(-MINUTE_MS),
        completedAt: at(),
        tokenUsage: {
          usedTokens: usage.usedTokens ?? 334_000,
          ...(usage.cacheExpiresInMs === undefined
            ? {}
            : { promptCacheExpiresAt: DateTime.formatIso(at(usage.cacheExpiresInMs)) }),
          updatedAt: DateTime.formatIso(at()),
        },
      },
    ],
    runtimeRequests: [],
    turnItems: [],
    contextTransfers: [],
    attempts: [],
    nodes: [],
    subagents: [],
    providerSessions: [],
    plans: [],
    checkpointScopes: [],
    checkpoints: [],
    contextHandoffs: [],
    visibleTurnItems: [],
    updatedAt: at(),
  };
}

describe("cacheGuardWindow", () => {
  it("watches only contexts at or above the threshold, until the cache expires", () => {
    const hour = { cacheExpiresInMs: 60 * MINUTE_MS };
    expect(cacheGuardWindow(projection({ ...hour, usedTokens: 299_999 }), NOW_MS, 300_000)).toBe(
      null,
    );
    expect(cacheGuardWindow(projection({ ...hour, usedTokens: 300_000 }), NOW_MS, 300_000)).toEqual(
      {
        runId,
        startMs: NOW_MS + 58 * MINUTE_MS,
        endMs: NOW_MS + 60 * MINUTE_MS,
        usedTokens: 300_000,
      },
    );
    // No reported TTL, or already expired: nothing left to keep warm.
    expect(cacheGuardWindow(projection(), NOW_MS, 300_000)).toBeNull();
    expect(cacheGuardWindow(projection(hour), NOW_MS + 61 * MINUTE_MS, 300_000)).toBeNull();
  });
});

describe("cacheGuardAutoAction", () => {
  const base = {
    settings: { ...defaults, enabled: true },
    upstreamCompactsBeforeExpiry: false,
    consecutivePings: 0,
    latestRunKind: "human" as const,
  };

  it("is off by default and in warn mode", () => {
    expect(defaults).toEqual({
      enabled: false,
      mode: "warn",
      minContextTokens: 300_000,
      maxConsecutivePings: 2,
    });
    expect(cacheGuardAutoAction({ ...base, settings: defaults })).toBe("none");
    expect(cacheGuardAutoAction(base)).toBe("none");
  });

  it("pings until the consecutive cap", () => {
    const warm = { ...base, settings: { ...base.settings, mode: "warmPing" as const } };
    expect(cacheGuardAutoAction(warm)).toBe("ping");
    expect(cacheGuardAutoAction({ ...warm, consecutivePings: 1, latestRunKind: "ping" })).toBe(
      "ping",
    );
    expect(cacheGuardAutoAction({ ...warm, consecutivePings: 2, latestRunKind: "ping" })).toBe(
      "none",
    );
  });

  it("asks for one handoff per idle spell", () => {
    const handoff = { ...base, settings: { ...base.settings, mode: "promptHandoff" as const } };
    expect(cacheGuardAutoAction(handoff)).toBe("handoff");
    expect(cacheGuardAutoAction({ ...handoff, latestRunKind: "handoff" })).toBe("none");
  });

  it("stays out of the way of upstream compaction before expiry", () => {
    for (const mode of ["warmPing", "promptHandoff"] as const) {
      expect(
        cacheGuardAutoAction({
          ...base,
          settings: { ...base.settings, mode },
          upstreamCompactsBeforeExpiry: true,
        }),
      ).toBe("none");
    }
  });
});

describe("consecutive pings", () => {
  it("reset only when a person finishes a turn", () => {
    const user = { id: MessageId.make("m"), createdBy: "user" as const };
    const ping = { id: MessageId.make("cache-guard-ping:t:r"), createdBy: "agent" as const };
    const scheduled = { id: MessageId.make("s"), createdBy: "agent" as const };
    expect(cacheGuardRunKind(user)).toBe("human");
    expect(cacheGuardRunKind(ping)).toBe("ping");
    expect(cacheGuardRunKind(scheduled)).toBe("other");
    expect(nextConsecutivePings(2, "human")).toBe(0);
    expect(nextConsecutivePings(2, "ping")).toBe(2);
    expect(nextConsecutivePings(2, "other")).toBe(2);
  });
});

describe("CacheGuardService", () => {
  const run = (options: {
    readonly cacheGuard: Partial<CacheGuardSettings>;
    readonly idleCompaction?: "beforeCacheExpires";
    readonly body: (
      service: CacheGuardService.CacheGuardService["Service"],
      dispatched: Array<{ readonly commandId: string; readonly text: string }>,
    ) => Effect.Effect<void, CacheGuardError>;
  }) =>
    Effect.gen(function* () {
      yield* TestClock.setTime(NOW_MS);
      const data = projection({ cacheExpiresInMs: 60 * MINUTE_MS });
      const dispatched: Array<{ readonly commandId: string; readonly text: string }> = [];
      const streamDone = yield* Deferred.make<void>();
      const dependencies = Layer.mergeAll(
        Layer.mock(Orchestrator.OrchestratorV2)({
          streamDomainEvents: Stream.make({
            id: EventId.make("completed"),
            type: "run.updated" as const,
            threadId,
            runId,
            occurredAt: at(),
            payload: data.runs[0]!,
          }).pipe(Stream.ensuring(Deferred.succeed(streamDone, undefined))),
          dispatch: (command) =>
            Effect.sync(() => {
              if (command.type === "message.dispatch")
                dispatched.push({ commandId: command.commandId, text: command.text });
              return { sequence: 1, storedEvents: [] };
            }),
        }),
        Layer.mock(ProjectionStore.ProjectionStoreV2)({
          getThread: () => Effect.succeed(data.thread),
          getThreadRecords: () => Effect.succeed(data),
        }),
        Layer.mock(ServerSettings.ServerSettingsService)({
          getSettings: Effect.succeed({
            ...DEFAULT_SERVER_SETTINGS,
            ...(options.idleCompaction ? { idleCompaction: options.idleCompaction } : {}),
            cacheGuard: { ...defaults, enabled: true, ...options.cacheGuard },
          }),
        }),
      );
      yield* Effect.gen(function* () {
        const service = yield* CacheGuardService.make;
        yield* Deferred.await(streamDone);
        yield* options.body(service, dispatched);
      }).pipe(Effect.scoped, Effect.provide(dependencies));
    });

  it.effect("warm-pings once shortly before the cache expires", () =>
    run({
      cacheGuard: { mode: "warmPing" },
      body: (_service, dispatched) =>
        Effect.gen(function* () {
          yield* TestClock.adjust(57 * MINUTE_MS);
          expect(dispatched).toEqual([]);
          yield* TestClock.adjust(2 * MINUTE_MS);
          expect(dispatched).toEqual([
            {
              commandId: "server:cache-guard-ping:big-thread:run-1",
              text: CACHE_GUARD_PING_TEXT,
            },
          ]);
        }),
    }),
  );

  it.effect("sends nothing when upstream compacts before the cache expires", () =>
    run({
      cacheGuard: { mode: "warmPing" },
      idleCompaction: "beforeCacheExpires",
      body: (_service, dispatched) =>
        Effect.gen(function* () {
          yield* TestClock.adjust(60 * MINUTE_MS);
          expect(dispatched).toEqual([]);
        }),
    }),
  );

  it.effect("lists watched threads and refuses manual pings past the cap", () =>
    run({
      cacheGuard: { mode: "warn", maxConsecutivePings: 1 },
      body: (service, dispatched) =>
        Effect.gen(function* () {
          const listed = yield* service.list();
          expect(listed.threads).toEqual([
            {
              threadId,
              usedTokens: 334_000,
              cacheExpiresAt: DateTime.formatIso(at(60 * MINUTE_MS)),
              consecutivePings: 0,
              maxConsecutivePings: 1,
            },
          ]);
          const warmed = yield* service.keepWarm(threadId);
          expect(warmed.consecutivePings).toBe(1);
          const refused = yield* Effect.match(service.keepWarm(threadId), {
            onFailure: (error) => error.message,
            onSuccess: () => "sent",
          });
          expect(refused).toContain("Ping limit reached");
          yield* service.requestHandoff(threadId);
          expect(dispatched.map((entry) => entry.commandId)).toEqual([
            "server:cache-guard-ping:big-thread:run-1",
            "server:cache-guard-handoff:big-thread:run-1",
          ]);
        }),
    }),
  );
});
