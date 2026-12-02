import type { EnvironmentId } from "@t3tools/contracts";
import { isLoopbackHost } from "@t3tools/shared/preview";

import { resolveReachableExternalServerUrl } from "~/browser/browserTargetResolver";

/**
 * Whether this machine's own localhost is the environment's localhost. `*.localhost` local
 * domains always resolve to the viewing machine, so for any other environment they would open
 * the wrong host even when its ports are reachable by private address.
 */
export function sharesEnvironmentLoopback(environmentId: EnvironmentId): boolean {
  try {
    const resolved = resolveReachableExternalServerUrl(environmentId, "http://localhost/");
    return isLoopbackHost(new URL(resolved).hostname);
  } catch {
    return false;
  }
}
