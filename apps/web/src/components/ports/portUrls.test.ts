import { EnvironmentId } from "@t3tools/contracts";
import { beforeEach, describe, expect, it, vi } from "vite-plus/test";

const readPreparedConnection = vi.hoisted(() => vi.fn());
const env = vi.hoisted(() => ({ isElectron: false }));

vi.mock("~/state/session", () => ({ readPreparedConnection }));
vi.mock("~/env", () => env);

import { resolveExternalServerUrl } from "~/browser/browserTargetResolver";
import { sharesEnvironmentLoopback } from "./portUrls";

const environmentId = EnvironmentId.make("environment-1");

describe("port URLs for the system browser", () => {
  beforeEach(() => {
    readPreparedConnection.mockReset();
    env.isElectron = false;
  });

  it("treats a loopback environment as sharing this machine's localhost", () => {
    readPreparedConnection.mockReturnValue({ httpBaseUrl: "http://localhost:3773" });
    expect(sharesEnvironmentLoopback(environmentId)).toBe(true);
    expect(resolveExternalServerUrl(environmentId, "http://localhost:5173")).toBe(
      "http://localhost:5173/",
    );
  });

  it("treats the desktop's own primary backend as host-local", () => {
    env.isElectron = true;
    readPreparedConnection.mockReturnValue({
      httpBaseUrl: "http://127.0.0.1:3773",
      target: { _tag: "PrimaryConnectionTarget" },
    });
    expect(sharesEnvironmentLoopback(environmentId)).toBe(true);
  });

  it("maps a private-network environment's ports but not its *.localhost domains", () => {
    env.isElectron = true;
    readPreparedConnection.mockReturnValue({
      httpBaseUrl: "http://192.168.1.25:3773",
      target: { _tag: "BearerConnectionTarget", connectionId: "saved-remote" },
    });
    expect(sharesEnvironmentLoopback(environmentId)).toBe(false);
    expect(resolveExternalServerUrl(environmentId, "http://localhost:5173")).toBe(
      "http://192.168.1.25:5173/",
    );
  });

  it("keeps a non-direct environment's URL unresolved and not host-local", () => {
    env.isElectron = true;
    readPreparedConnection.mockReturnValue({
      httpBaseUrl: "https://relay.example.com",
      target: { _tag: "RelayConnectionTarget" },
    });
    expect(sharesEnvironmentLoopback(environmentId)).toBe(false);
    expect(resolveExternalServerUrl(environmentId, "http://localhost:5173")).toBe(
      "http://localhost:5173",
    );
  });

  it("is not host-local while the environment is disconnected", () => {
    readPreparedConnection.mockReturnValue(undefined);
    expect(sharesEnvironmentLoopback(environmentId)).toBe(false);
  });
});
