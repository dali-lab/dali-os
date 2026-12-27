import { describe, expect, it } from "vitest";
import { mentorPairLabel, type BoardMentorPair } from "../mentor-pair-label";

const pair = (mentor: string, mentee: string, projectId = "p1"): BoardMentorPair => ({
  projectId,
  mentorUserId: mentor,
  menteeUserId: mentee,
  mentorName: mentor,
  menteeName: mentee,
});

describe("mentorPairLabel", () => {
  it("names a mentee's mentors once each", () => {
    expect(mentorPairLabel([pair("Ada", "Bo"), pair("Ada", "Bo")], "Bo", "p1")).toBe("Mentored by Ada");
  });

  it("names two mentees and counts the rest", () => {
    const pairs = [pair("Ada", "Bo"), pair("Ada", "Cy"), pair("Ada", "Di"), pair("Ada", "Ed")];
    expect(mentorPairLabel(pairs, "Ada", "p1")).toBe("Mentoring Bo, Cy +2");
  });

  it("says nothing for another project or someone unpaired", () => {
    expect(mentorPairLabel([pair("Ada", "Bo")], "Bo", "p2")).toBeNull();
    expect(mentorPairLabel([pair("Ada", "Bo")], "Cy", "p1")).toBeNull();
  });
});
