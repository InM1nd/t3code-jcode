import { EnvironmentId } from "@t3tools/contracts";
import { describe, expect, it } from "vite-plus/test";

import { remoteUsesServerBrowser } from "./remotePreviewRuntime";

const local = EnvironmentId.make("env-local");
const remote = EnvironmentId.make("env-remote");

describe("remoteUsesServerBrowser", () => {
  it("sends a remote environment's tabs to its server browser", () => {
    expect(remoteUsesServerBrowser(remote, local)).toBe(true);
  });

  it("leaves the primary environment to upstream's choice", () => {
    expect(remoteUsesServerBrowser(local, local)).toBe(false);
  });

  it("does nothing before the primary environment is known", () => {
    expect(remoteUsesServerBrowser(remote, null)).toBe(false);
  });
});
