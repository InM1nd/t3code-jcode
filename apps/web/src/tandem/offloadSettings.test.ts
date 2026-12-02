import { describe, expect, it } from "vite-plus/test";

import { replaceOrRemoveAt, setProfileField } from "./offloadSettings";

describe("replaceOrRemoveAt", () => {
  const paths = ["/a", "/b"];

  it("appends a value typed into the trailing blank row", () => {
    expect(replaceOrRemoveAt(paths, 2, " /c ")).toEqual(["/a", "/b", "/c"]);
    expect(replaceOrRemoveAt(paths, 2, "  ")).toBe(paths);
  });

  it("edits or removes an existing row", () => {
    expect(replaceOrRemoveAt(paths, 0, "/z")).toEqual(["/z", "/b"]);
    expect(replaceOrRemoveAt(paths, 0, "")).toEqual(["/b"]);
  });
});

describe("setProfileField", () => {
  const profiles = [{ projectKey: "p1", remoteWorkspaceRoot: "/work" }];

  it("removes the profile when its project is cleared", () => {
    expect(setProfileField(profiles, 0, "projectKey", " ")).toEqual([]);
  });

  it("sets and clears optional fields", () => {
    expect(setProfileField(profiles, 0, "remoteProjectId", " project-work ")).toEqual([
      { projectKey: "p1", remoteWorkspaceRoot: "/work", remoteProjectId: "project-work" },
    ]);
    expect(setProfileField(profiles, 0, "remoteWorkspaceRoot", "")).toEqual([{ projectKey: "p1" }]);
  });

  it("stores only an opt-out of the worktree default", () => {
    const off = setProfileField(profiles, 0, "defaultWorktree", false);
    expect(off[0]?.defaultWorktree).toBe(false);
    expect(setProfileField(off, 0, "defaultWorktree", true)[0]).not.toHaveProperty(
      "defaultWorktree",
    );
  });
});
