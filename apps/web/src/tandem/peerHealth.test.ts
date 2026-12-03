import { ProjectId, ScheduledTaskUpsertInput, type PeerHealthSnapshot } from "@t3tools/contracts";
import * as Schema from "effect/Schema";
import { describe, expect, it } from "vite-plus/test";

import {
  MAINTENANCE_PRESETS,
  buildMaintenanceTaskInput,
  findScheduledPreset,
  pickMaintenanceProject,
} from "./maintenancePresets";
import { classifyPeerHealth, formatUptime, summarizePeerHealth } from "./peerHealth";

const decodeUpsert = Schema.decodeSync(ScheduledTaskUpsertInput);

const snapshot = (overrides: Partial<PeerHealthSnapshot> = {}): PeerHealthSnapshot => ({
  hostname: "desk-pc",
  platform: "linux",
  uptimeSeconds: 7200,
  memoryTotalBytes: 32,
  memoryFreeBytes: 16,
  memoryUsedPercent: 50,
  cpuCount: 8,
  loadAvg1m: 1,
  activeWorkerCount: 0,
  sampledAt: "2026-12-03T00:00:00.000Z",
  ...overrides,
});

describe("classifyPeerHealth", () => {
  it("is offline without a connection or a snapshot", () => {
    expect(classifyPeerHealth(snapshot(), false)).toBe("offline");
    expect(classifyPeerHealth(null, true)).toBe("offline");
  });

  it("is healthy when idle with headroom", () => {
    expect(classifyPeerHealth(snapshot(), true)).toBe("healthy");
  });

  it("is busy with a running worker, high RAM, or moderate load", () => {
    expect(classifyPeerHealth(snapshot({ activeWorkerCount: 1 }), true)).toBe("busy");
    expect(classifyPeerHealth(snapshot({ memoryUsedPercent: 80 }), true)).toBe("busy");
    expect(classifyPeerHealth(snapshot({ loadAvg1m: 6 }), true)).toBe("busy");
  });

  it("is high load near full RAM or a saturated CPU, even with workers", () => {
    expect(classifyPeerHealth(snapshot({ memoryUsedPercent: 95 }), true)).toBe("highLoad");
    expect(classifyPeerHealth(snapshot({ loadAvg1m: 9, activeWorkerCount: 2 }), true)).toBe(
      "highLoad",
    );
  });

  it("ignores load where the OS reports none", () => {
    expect(classifyPeerHealth(snapshot({ loadAvg1m: null, cpuCount: 0 }), true)).toBe("healthy");
  });
});

describe("formatting", () => {
  it("summarizes workers, RAM, and load", () => {
    expect(summarizePeerHealth(snapshot({ activeWorkerCount: 1, memoryUsedPercent: 62.4 }))).toBe(
      "1 worker · RAM 62% · load 1.00",
    );
    expect(summarizePeerHealth(snapshot({ activeWorkerCount: 3, loadAvg1m: null }))).toBe(
      "3 workers · RAM 50%",
    );
  });

  it("formats uptime in minutes, hours, then days", () => {
    expect(formatUptime(59)).toBe("0m");
    expect(formatUptime(45 * 60)).toBe("45m");
    expect(formatUptime(5 * 3600)).toBe("5h");
    expect(formatUptime(3 * 86400)).toBe("3d");
  });
});

describe("maintenance presets", () => {
  const projectId = ProjectId.make("project-1");

  it("builds an upsert the scheduled-task contract accepts for every preset", () => {
    for (const preset of MAINTENANCE_PRESETS) {
      const input = buildMaintenanceTaskInput({
        preset,
        projectId,
        modelSelection: { instanceId: "codex", model: "gpt-5" } as never,
        runtimeMode: "full-access",
      });
      expect(decodeUpsert(input).title).toBe(preset.title);
      expect(input.workspaceStrategy).toEqual({ type: "root" });
      expect(input.threadId).toBeNull();
    }
  });

  it("creates every preset paused so nothing runs before the user enables it", () => {
    for (const preset of MAINTENANCE_PRESETS) {
      const input = buildMaintenanceTaskInput({
        preset,
        projectId,
        modelSelection: { instanceId: "codex", model: "gpt-5" } as never,
        runtimeMode: "full-access",
      });
      expect(decodeUpsert(input).enabled).toBe(false);
    }
  });

  it("schedules the drift dry-run weekly and the hygiene check nightly", () => {
    const [drift, hygiene] = MAINTENANCE_PRESETS;
    expect(drift?.schedule).toEqual({ type: "fixed_time", timeOfDay: "09:00", weekdays: [1] });
    expect(drift?.prompt).toContain("git merge --no-commit --no-ff upstream/main");
    expect(drift?.prompt).toContain("git worktree remove --force");
    expect(hygiene?.schedule).toEqual({ type: "fixed_time", timeOfDay: "03:00" });
    expect(hygiene?.prompt).toContain("vp run check:changed");
  });

  it("finds a preset already scheduled in the same project only", () => {
    const preset = MAINTENANCE_PRESETS[0]!;
    const other = ProjectId.make("project-2");
    const tasks = [{ title: preset.title, projectId: other }];
    expect(findScheduledPreset(tasks, preset, projectId)).toBeNull();
    expect(findScheduledPreset(tasks, preset, other)).toEqual(tasks[0]);
  });

  it("picks the matching clone, then a pinned project, then any open one", () => {
    const project = (id: string, workspaceRoot: string, extra: object = {}) => ({
      id: ProjectId.make(id),
      workspaceRoot,
      ...extra,
    });
    const projects = [
      project("archived", "/home/me/code/t3code-jcode", { archivedAt: "2026-01-01" }),
      project("scratch", "/tmp/scratch", { isScratch: true as const }),
      project("other", "/home/me/code/other"),
      project("pinned", "/home/me/code/pinned", { pinnedAt: "2026-01-01" }),
      project("clone", "C:\\code\\t3code-jcode\\"),
    ];
    expect(pickMaintenanceProject(projects, "/Users/me/code/t3code-jcode")?.id).toBe("clone");
    expect(pickMaintenanceProject(projects, "/Users/me/code/missing")?.id).toBe("pinned");
    expect(pickMaintenanceProject(projects.slice(0, 3), null)?.id).toBe("other");
    expect(pickMaintenanceProject([], null)).toBeNull();
  });
});
