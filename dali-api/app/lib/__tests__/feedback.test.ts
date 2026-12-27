import { describe, it, expect } from "vitest";
import {
  feedbackScope,
  parseFeedbackSource,
  isFeedbackScreenshotKey,
  newFeedbackScreenshotKey,
} from "../feedback";

describe("isFeedbackScreenshotKey", () => {
  it("accepts the key the composer mints, once the presign route scopes it", () => {
    expect(isFeedbackScreenshotKey(`uploads/${newFeedbackScreenshotKey()}`)).toBe(true);
  });

  it("rejects keys from anywhere else", () => {
    expect(isFeedbackScreenshotKey("uploads/avatars/u1/x.png")).toBe(false);
    expect(isFeedbackScreenshotKey("uploads/feedback/../payroll-imports/x.png")).toBe(false);
    expect(isFeedbackScreenshotKey("https://example.com/a.png")).toBe(false);
  });
});

describe("feedbackScope", () => {
  const member = { userId: "ada", core: false, alumni: false };
  const alum = { userId: "grace", core: false, alumni: true };

  it("shows members both feeds unless they filter", () => {
    expect(feedbackScope(member)).toEqual({});
    expect(feedbackScope(member, "members")).toEqual({ alumni: false });
    expect(feedbackScope(member, "alumni")).toEqual({ alumni: true });
  });

  it("keeps alumni to alumni posts", () => {
    expect(feedbackScope(alum)).toEqual({ alumni: true });
    expect(feedbackScope(alum, "members")).toEqual({ alumni: true });
  });

  it("parses only known sources", () => {
    expect(parseFeedbackSource("alumni")).toBe("alumni");
    expect(parseFeedbackSource("members")).toBe("members");
    expect(parseFeedbackSource("partners")).toBe("all");
    expect(parseFeedbackSource(null)).toBe("all");
  });
});
