import { LOADOUT_FORENSICS_WS_METHODS } from "@t3tools/contracts";
import { createEnvironmentRpcQueryAtomFamily } from "@t3tools/client-runtime/state/runtime";

import { connectionAtomRuntime } from "../connection/runtime";

/** Read only while the turn usage popover is open; each read spawns `loadout check`. */
export const loadoutCheck = createEnvironmentRpcQueryAtomFamily(connectionAtomRuntime, {
  label: "loadout-forensics:loadout-check",
  tag: LOADOUT_FORENSICS_WS_METHODS.loadoutCheck,
  staleTimeMs: 60_000,
  idleTtlMs: 5 * 60_000,
});

/** Read only after the user asks for a digest; the CLI scans a week of transcripts. */
export const costForensics = createEnvironmentRpcQueryAtomFamily(connectionAtomRuntime, {
  label: "loadout-forensics:cost-forensics",
  tag: LOADOUT_FORENSICS_WS_METHODS.costForensics,
  staleTimeMs: 5 * 60_000,
  idleTtlMs: 10 * 60_000,
});
