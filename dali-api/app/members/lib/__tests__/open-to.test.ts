import { describe, it, expect } from "vitest";
import { NOTHING_OPEN, OPEN_TO_CHOICES, onboardingOpenTo, openToLine, openToPatch, parseJsonList } from "../open-to";

describe("open-to choices", () => {
  it("lists the four tiles, without Partner referrals in order", () => {
    expect(OPEN_TO_CHOICES.map((c) => c.title)).toEqual([
      "Coffee chats",
      "Resume reviews",
      "Mentor a project",
      "Speak at a lab event",
    ]);
  });
});

describe("parseJsonList", () => {
  it("parses the topic list and drops anything that is not a string list", () => {
    expect(parseJsonList('["a","b",3]')).toEqual(["a", "b"]);
    expect(parseJsonList("nope")).toEqual([]);
    expect(parseJsonList('{"a":1}')).toEqual([]);
  });
});

describe("openToPatch", () => {
  const choices = { coffeeChats: true, resumeReviews: true, mentoring: false, speaking: true };

  it("sets both the resume and portfolio columns from the one resume tile", () => {
    expect(openToPatch(choices)).toEqual({
      coffeeChats: true,
      resumeReviews: true,
      portfolioReviews: true,
      mentoring: false,
      speaking: true,
    });
    expect(openToPatch({ ...choices, resumeReviews: false })).toMatchObject({
      resumeReviews: false,
      portfolioReviews: false,
    });
  });
});

describe("onboardingOpenTo", () => {
  const columns = {
    openToCoffeeChats: true,
    openToResumeReviews: false,
    openToPortfolioReviews: true,
    openToMentoring: false,
    openToSpeaking: true,
  };

  it("offers nothing on before the alum answers, even with Coffee chats on by default", () => {
    expect(onboardingOpenTo({ ...columns, alumniConfirmedFields: ["funFact"] })).toEqual(NOTHING_OPEN);
  });

  it("keeps what the alum chose once they answered", () => {
    expect(onboardingOpenTo({ ...columns, alumniConfirmedFields: ["openTo"] })).toEqual({
      coffeeChats: true,
      resumeReviews: true,
      mentoring: false,
      speaking: true,
    });
  });
});

describe("openToLine", () => {
  it("is null with nothing on", () => {
    expect(openToLine(NOTHING_OPEN)).toBeNull();
  });

  it("lists what is on in tile order, in a sentence", () => {
    expect(openToLine({ ...NOTHING_OPEN, coffeeChats: true })).toBe("Coffee chats");
    expect(openToLine({ coffeeChats: true, resumeReviews: true, mentoring: false, speaking: true })).toBe(
      "Coffee chats, resume reviews and talks at lab events",
    );
  });
});
