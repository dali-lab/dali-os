import { describe, it, expect } from "vitest";
import {
  QUEST_FIELDS,
  SKIPPED_ANSWER,
  questPercent,
  filledCount,
  nextQuestField,
  isQuestFieldKey,
  renderQuestion,
  toQuestProfile,
  splitAnswerList,
  CHOICE_FIELD_KEYS,
  birthdayFromParts,
  choiceLabel,
  classYearChoices,
  isChoiceFieldKey,
  type QuestProfile,
} from "../quest";

const empty = (): QuestProfile =>
  Object.fromEntries(QUEST_FIELDS.map((f) => [f.key, null])) as QuestProfile;

const baseUser = {
  firstName: "Ada",
  lastName: "Lovelace",
  personalEmail: null,
  preferredEmail: null,
  classYear: null,
  currentLocation: null,
  hometown: null,
  birthday: null,
  majors: [] as string[],
  minors: [] as string[],
  askMeAbout: [] as string[],
  funFact: null,
  outsideOfWork: null,
  dietaryRestrictions: null,
  linkedinUrl: null,
  personalSite: null,
};

describe("quest fields", () => {
  it("has unique keys and a question for each", () => {
    const keys = QUEST_FIELDS.map((f) => f.key);
    expect(new Set(keys).size).toBe(keys.length);
    for (const f of QUEST_FIELDS) {
      expect(f.question.length).toBeGreaterThan(0);
      expect(f.label.length).toBeGreaterThan(0);
    }
  });

  it("asks the required fields (name, email) first", () => {
    expect(QUEST_FIELDS[0]).toMatchObject({ key: "name", required: true });
    expect(QUEST_FIELDS[1]).toMatchObject({ key: "email", required: true });
    expect(QUEST_FIELDS.filter((f) => f.required).map((f) => f.key)).toEqual(["name", "email"]);
  });

  it("covers the real onboarding checklist", () => {
    const keys = QUEST_FIELDS.map((f) => f.key);
    for (const key of [
      "name",
      "email",
      "classYear",
      "currentLocation",
      "work",
      "history",
      "pastWork",
      "funFact",
      "askMeAbout",
      "outsideOfWork",
      "majors",
      "minors",
      "hometown",
      "birthday",
      "dietaryRestrictions",
      "linkedinUrl",
      "personalSite",
      "openTo",
    ]) {
      expect(keys).toContain(key);
    }
  });

  it("recognizes its own keys and rejects others", () => {
    expect(isQuestFieldKey("hometown")).toBe(true);
    expect(isQuestFieldKey("pronouns")).toBe(false);
    expect(isQuestFieldKey("walletPassSecret")).toBe(false);
    expect(isQuestFieldKey(undefined)).toBe(false);
  });
});

describe("renderQuestion", () => {
  it("fills the name and emails on file into the confirm questions", () => {
    const name = QUEST_FIELDS.find((f) => f.key === "name")!;
    const email = QUEST_FIELDS.find((f) => f.key === "email")!;
    expect(renderQuestion(name, { fullName: "Ada Lovelace" })).toContain("Ada Lovelace");
    expect(renderQuestion(email, { emails: ["a@x.com", "b@y.com"] })).toContain("\n• a@x.com\n• b@y.com");
  });

  it("falls back to generic wording without context", () => {
    const name = QUEST_FIELDS.find((f) => f.key === "name")!;
    expect(renderQuestion(name)).toContain("what we have on file");
    expect(renderQuestion(name)).not.toContain("{name}");
    const email = QUEST_FIELDS.find((f) => f.key === "email")!;
    expect(renderQuestion(email)).not.toContain("{emails}");
  });

  it("lists the stored DALI history in the history question", () => {
    const history = QUEST_FIELDS.find((f) => f.key === "history")!;
    const rendered = renderQuestion(history, {
      historyLines: ["21F: Gund Gallery (Design P1)", "22W: Core, Operations"],
    });
    expect(rendered).toContain("• 21F: Gund Gallery (Design P1)");
    expect(rendered).toContain("• 22W: Core, Operations");
    expect(rendered).not.toContain("{history}");
    expect(renderQuestion(history)).toContain("nothing on file yet");
  });
});

describe("splitAnswerList", () => {
  it("splits on commas, semicolons and new lines and drops blanks", () => {
    expect(splitAnswerList(" Economics; Studio Art ,\nMath, ")).toEqual(["Economics", "Studio Art", "Math"]);
    expect(splitAnswerList("  ")).toEqual([]);
  });
});

describe("questPercent", () => {
  it("is 0 when nothing is filled and 100 when everything is", () => {
    expect(questPercent(empty())).toBe(0);
    const full = Object.fromEntries(QUEST_FIELDS.map((f) => [f.key, "x"])) as QuestProfile;
    expect(questPercent(full)).toBe(100);
  });

  it("ignores whitespace-only values", () => {
    const p = empty();
    p.majors = "   ";
    expect(filledCount(p)).toBe(0);
    p.majors = "CS";
    expect(filledCount(p)).toBe(1);
    expect(questPercent(p)).toBe(Math.round(100 / QUEST_FIELDS.length));
  });
});

describe("nextQuestField", () => {
  it("asks fields in order, skipping filled ones", () => {
    const p = empty();
    expect(nextQuestField(p)?.key).toBe("name");
    p.name = "Ada Lovelace";
    expect(nextQuestField(p)?.key).toBe("email");
  });

  it("runs out once every optional field is filled or stored as skipped", () => {
    const p = empty();
    for (const f of QUEST_FIELDS) p[f.key] = f.required ? "x" : SKIPPED_ANSWER;
    expect(nextQuestField(p)).toBeNull();
  });
});

describe("toQuestProfile", () => {
  it("passes text columns through and stringifies classYear", () => {
    const profile = toQuestProfile({
      user: { ...baseUser, classYear: 2019, hometown: "Austin" },
      confirmed: [],
      workCount: 0,
    });
    expect(profile.classYear).toBe("2019");
    expect(profile.hometown).toBe("Austin");
    expect(profile.majors).toBeNull();
    expect(profile.linkedinUrl).toBeNull();
  });

  it("fills confirm-kind fields only once their key is confirmed", () => {
    const before = toQuestProfile({ user: baseUser, confirmed: [], workCount: 0 });
    expect(before.name).toBeNull();
    expect(before.email).toBeNull();
    expect(before.history).toBeNull();
    expect(before.openTo).toBeNull();
    const after = toQuestProfile({
      user: { ...baseUser, personalEmail: "ada@x.com" },
      confirmed: ["name", "email", "history", "openTo"],
      workCount: 0,
    });
    expect(after.name).toBe("Ada Lovelace");
    expect(after.email).toBe("ada@x.com");
    expect(after.history).toBe("confirmed");
    expect(after.openTo).toBe("confirmed");
  });

  it("reads stored skips as done, counts them, and never skips a required field", () => {
    const keys = QUEST_FIELDS.map((f) => f.key);
    const profile = toQuestProfile({ user: baseUser, confirmed: [], skipped: keys, workCount: 0 });
    expect(profile.classYear).toBe(SKIPPED_ANSWER);
    expect(profile.name).toBeNull();
    expect(profile.email).toBeNull();
    expect(nextQuestField(profile)?.key).toBe("name");
    expect(filledCount(profile)).toBe(QUEST_FIELDS.filter((f) => !f.required).length);
  });

  it("keeps a real answer over a stored skip", () => {
    const profile = toQuestProfile({
      user: { ...baseUser, classYear: 2019 },
      confirmed: [],
      skipped: ["classYear"],
      workCount: 0,
    });
    expect(profile.classYear).toBe("2019");
  });

  it("shows the preferred email over the personal one once confirmed", () => {
    const profile = toQuestProfile({
      user: {
        ...baseUser,
        personalEmail: "ada@x.com",
        preferredEmail: "ada@dartmouth.edu",
      },
      confirmed: ["email"],
      workCount: 0,
    });
    expect(profile.email).toBe("ada@dartmouth.edu");
  });

  it("passes birthday through as a text field", () => {
    const profile = toQuestProfile({
      user: { ...baseUser, birthday: "2001-06-05" },
      confirmed: [],
      workCount: 0,
    });
    expect(profile.birthday).toBe("2001-06-05");
  });

  it("counts work filled from a confirmation or an existing work experience row", () => {
    expect(toQuestProfile({ user: baseUser, confirmed: [], workCount: 1 }).work).toBe("on file");
    expect(toQuestProfile({ user: baseUser, confirmed: ["work"], workCount: 0 }).work).toBe(
      "on file",
    );
    expect(toQuestProfile({ user: baseUser, confirmed: [], workCount: 0 }).work).toBeNull();
  });

  it("counts the job before that from a confirmation or a second work row", () => {
    expect(toQuestProfile({ user: baseUser, confirmed: [], workCount: 1 }).pastWork).toBeNull();
    expect(toQuestProfile({ user: baseUser, confirmed: [], workCount: 2 }).pastWork).toBe("on file");
    expect(toQuestProfile({ user: baseUser, confirmed: ["pastWork"], workCount: 0 }).pastWork).toBe(
      "on file",
    );
  });

  it("joins list columns and leaves empty lists unanswered", () => {
    const profile = toQuestProfile({
      user: { ...baseUser, majors: ["Computer Science", "Studio Art"], askMeAbout: ["Grad school"] },
      confirmed: [],
      workCount: 0,
    });
    expect(profile.majors).toBe("Computer Science, Studio Art");
    expect(profile.askMeAbout).toBe("Grad school");
    expect(profile.minors).toBeNull();
  });

  it("keeps a null classYear null", () => {
    expect(
      toQuestProfile({ user: baseUser, confirmed: [], workCount: 0 }).classYear,
    ).toBeNull();
  });
});

describe("choice fields", () => {
  it("covers the structured fields and leaves free text alone", () => {
    expect([...CHOICE_FIELD_KEYS]).toEqual([
      "name",
      "email",
      "classYear",
      "currentLocation",
      "history",
      "askMeAbout",
      "birthday",
      "dietaryRestrictions",
      "openTo",
    ]);
    for (const key of ["work", "pastWork", "funFact", "outsideOfWork", "majors", "minors", "hometown", "linkedinUrl", "personalSite"]) {
      expect(isChoiceFieldKey(key)).toBe(false);
    }
  });

  it("builds the reply bubble for each choice", () => {
    expect(choiceLabel("name", { confirmed: true })).toBe("yep");
    expect(choiceLabel("email", { address: "ada@example.com" })).toBe("ada@example.com");
    expect(choiceLabel("classYear", { year: 2022 })).toBe("2022");
    expect(choiceLabel("currentLocation", { label: "Brooklyn, New York" })).toBe("Brooklyn, New York");
    expect(choiceLabel("history", { action: "looks-right" })).toBe("looks right");
    expect(choiceLabel("history", { action: "role" }, "Design")).toBe("Design");
    expect(choiceLabel("history", { action: "role-skip" })).toBe("not sure, skip");
    expect(choiceLabel("askMeAbout", { items: ["Startups", "Grad school"] })).toBe("Startups, Grad school");
    expect(choiceLabel("birthday", { month: 6, day: 5 })).toBe("June 5");
    expect(choiceLabel("dietaryRestrictions", { option: "Vegan" })).toBe("Vegan");
    expect(choiceLabel("openTo", { coffeeChats: true, mentoring: true })).toBe("coffee chats, mentoring");
    expect(choiceLabel("openTo", {})).toBe("none right now");
  });

  it("offers class years from next year back to 1990", () => {
    const years = classYearChoices(new Date(Date.UTC(2026, 5, 1)));
    expect(years[0]).toBe(2027);
    expect(years.at(-1)).toBe(1990);
    expect(new Set(years).size).toBe(years.length);
  });

  it("turns month, day and year into a date, rejecting impossible ones", () => {
    expect(birthdayFromParts(6, 5, 2001)).toBe("2001-06-05");
    expect(birthdayFromParts(2, 29, 2000)).toBe("2000-02-29");
    expect(birthdayFromParts(2, 29, 2001)).toBeNull();
    expect(birthdayFromParts(4, 31, 2001)).toBeNull();
    expect(birthdayFromParts(0, 1, 2001)).toBeNull();
    expect(birthdayFromParts(6, 5, 1850)).toBeNull();
    expect(birthdayFromParts(Number.NaN, 5, 2001)).toBeNull();
    expect(birthdayFromParts(6, 5, Number.NaN)).toBeNull();
  });

  it("counts a confirmed None as answered for dietary restrictions", () => {
    const user = { ...baseUser, dietaryRestrictions: "" };
    expect(toQuestProfile({ user, confirmed: [], workCount: 0 }).dietaryRestrictions).toBeNull();
    expect(toQuestProfile({ user, confirmed: ["dietaryRestrictions"], workCount: 0 }).dietaryRestrictions).toBe("None");
    expect(toQuestProfile({ user: { ...user, dietaryRestrictions: "Vegan" }, confirmed: [], workCount: 0 }).dietaryRestrictions).toBe("Vegan");
  });
});
