import type { EnvironmentId } from "@t3tools/contracts";

/**
 * Fork: a linked remote environment with a server browser opens new tabs there (Obscura or
 * Chromium), even when this desktop could tunnel its localhost, so its agents can inspect and
 * drive them. The tab's runtime switch still moves it to the local webview.
 */
export function remoteUsesServerBrowser(
  environmentId: EnvironmentId,
  primaryEnvironmentId: EnvironmentId | null,
): boolean {
  return primaryEnvironmentId !== null && environmentId !== primaryEnvironmentId;
}
