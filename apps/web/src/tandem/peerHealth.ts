import type { PeerHealthSnapshot } from "@t3tools/contracts";

export type PeerHealthStatus = "healthy" | "busy" | "highLoad" | "offline";

/** RAM or per-core load at which a machine should not take another worker. */
const HIGH_MEMORY_PERCENT = 90;
const HIGH_LOAD_PER_CORE = 1;
/** RAM or per-core load at which a machine is noticeably busy. */
const BUSY_MEMORY_PERCENT = 75;
const BUSY_LOAD_PER_CORE = 0.7;

function loadPerCore(snapshot: PeerHealthSnapshot): number | null {
  if (snapshot.loadAvg1m === null || snapshot.cpuCount <= 0) return null;
  return snapshot.loadAvg1m / snapshot.cpuCount;
}

export function classifyPeerHealth(
  snapshot: PeerHealthSnapshot | null,
  connected: boolean,
): PeerHealthStatus {
  if (!connected || snapshot === null) return "offline";
  const load = loadPerCore(snapshot);
  if (snapshot.memoryUsedPercent >= HIGH_MEMORY_PERCENT || (load ?? 0) >= HIGH_LOAD_PER_CORE) {
    return "highLoad";
  }
  if (
    snapshot.activeWorkerCount > 0 ||
    snapshot.memoryUsedPercent >= BUSY_MEMORY_PERCENT ||
    (load ?? 0) >= BUSY_LOAD_PER_CORE
  ) {
    return "busy";
  }
  return "healthy";
}

export const PEER_HEALTH_STATUS_LABELS: Record<PeerHealthStatus, string> = {
  healthy: "Healthy",
  busy: "Busy",
  highLoad: "High load",
  offline: "Offline",
};

function formatPercent(value: number): string {
  return `${Math.round(Math.min(100, Math.max(0, value)))}%`;
}

function formatLoad(snapshot: PeerHealthSnapshot): string | null {
  return snapshot.loadAvg1m === null ? null : snapshot.loadAvg1m.toFixed(2);
}

export function formatUptime(totalSeconds: number): string {
  const minutes = Math.floor(Math.max(0, totalSeconds) / 60);
  if (minutes < 60) return `${minutes}m`;
  const hours = Math.floor(minutes / 60);
  if (hours < 48) return `${hours}h`;
  return `${Math.floor(hours / 24)}d`;
}

/** One line for the chip: workers, RAM, and load, leaving out what the OS cannot report. */
export function summarizePeerHealth(snapshot: PeerHealthSnapshot): string {
  const workers = `${snapshot.activeWorkerCount} ${snapshot.activeWorkerCount === 1 ? "worker" : "workers"}`;
  const load = formatLoad(snapshot);
  return [
    workers,
    `RAM ${formatPercent(snapshot.memoryUsedPercent)}`,
    load === null ? null : `load ${load}`,
  ]
    .filter(Boolean)
    .join(" · ");
}
