import * as Schema from "effect/Schema";
import { describe, expect, it } from "vite-plus/test";

import { ProjectBoardItem } from "./projectBoard.ts";

const decodeItem = Schema.decodeUnknownSync(Schema.fromJsonString(ProjectBoardItem));

const handoff = {
  id: "handoff-1",
  sourceThreadId: "thread-1",
  summary: "Did it.",
  decisions: [],
  nextStep: "Ship it.",
  createdAt: "2026-10-06T00:00:00.000Z",
};

const row = (latestHandoff: object) =>
  JSON.stringify({
    id: "card-1",
    title: "Card",
    status: "inReview",
    source: "agent",
    latestHandoff,
    handoffHistory: [latestHandoff],
    createdAt: "2026-10-06T00:00:00.000Z",
    updatedAt: "2026-10-06T00:00:00.000Z",
  });

describe("ProjectBoardHandoff", () => {
  it("decodes a stored handoff written before file tracking", () => {
    const item = decodeItem(row(handoff));
    expect(item.latestHandoff?.summary).toBe("Did it.");
    expect(item.latestHandoff?.fileRefs).toBeUndefined();
    expect(item.latestHandoff?.baseCommit).toBeUndefined();
  });

  it("round-trips file refs and the base commit", () => {
    const fileRefs = [{ path: "src/a.ts", blobSha: "ce013625030ba8dba906f756967f9e9ca394464a" }];
    const item = decodeItem(row({ ...handoff, fileRefs, baseCommit: null }));
    expect(item.latestHandoff?.fileRefs).toEqual(fileRefs);
    expect(item.latestHandoff?.baseCommit).toBeNull();
  });
});
