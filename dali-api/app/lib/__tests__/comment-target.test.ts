import { describe, expect, it } from "vitest";
import { liveComment } from "../comment-target";

describe("liveComment", () => {
  it("keeps document and file comments and drops retired page guide ones", () => {
    expect(liveComment({ id: "c1", targetType: "doc" })).toEqual({ id: "c1", targetType: "doc" });
    expect(liveComment({ id: "c2", targetType: "file" })).toEqual({ id: "c2", targetType: "file" });
    expect(liveComment({ id: "c3", targetType: "pagedoc" })).toBeNull();
    expect(liveComment(null)).toBeNull();
  });
});
