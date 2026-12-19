import { describe, it, expect } from "vitest";
import { REACTION_FRAME_MS, reactionFrameIndex } from "../reaction";

describe("reactionFrameIndex", () => {
  it("steps through the frames in order", () => {
    expect(reactionFrameIndex(0, 6)).toBe(0);
    expect(reactionFrameIndex(REACTION_FRAME_MS - 1, 6)).toBe(0);
    expect(reactionFrameIndex(REACTION_FRAME_MS, 6)).toBe(1);
    expect(reactionFrameIndex(REACTION_FRAME_MS * 5, 6)).toBe(5);
  });

  it("loops back to the first frame after the last", () => {
    expect(reactionFrameIndex(REACTION_FRAME_MS * 6, 6)).toBe(0);
    expect(reactionFrameIndex(REACTION_FRAME_MS * 13, 6)).toBe(1);
  });

  it("stays on the only frame of a single-frame reaction", () => {
    expect(reactionFrameIndex(REACTION_FRAME_MS * 3, 1)).toBe(0);
  });

  it("handles a clock that reads before the start and an empty reaction", () => {
    expect(reactionFrameIndex(-50, 6)).toBe(0);
    expect(reactionFrameIndex(1000, 0)).toBe(0);
  });
});
