import { describe, expect, it } from "vitest";
import { mentorPairLabel, type BoardMentorPair } from "../mentor-pair-label";

const pair = (mentor: string, mentee: string, projectId = "p1"): BoardMentorPair => ({
  projectId,
  mentorUserId: mentor,
  menteeUserId: mentee,
  mentorName: `Mentor ${mentor}`,
  menteeName: `Mentee ${mentee}`,
});

describe("mentorPairLabel", () => {
  it("names the mentor for a mentee", () => {
    expect(mentorPairLabel([pair("m1", "e1")], "e1", "p1")).toBe("Mentored by Mentor m1");
  });

  it("names the mentees for a mentor and collapses a long list", () => {
    const pairs = [pair("m1", "e1"), pair("m1", "e2"), pair("m1", "e3")];
    expect(mentorPairLabel(pairs, "m1", "p1")).toBe("Mentoring Mentee e1, Mentee e2 +1");
  });

  it("only counts pairs on the same project", () => {
    expect(mentorPairLabel([pair("m1", "e1", "p2")], "e1", "p1")).toBeNull();
  });

  it("is null for someone with no pair", () => {
    expect(mentorPairLabel([pair("m1", "e1")], "x", "p1")).toBeNull();
  });
});
