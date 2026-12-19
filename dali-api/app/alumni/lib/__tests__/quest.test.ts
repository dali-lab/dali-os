import { describe, it, expect } from "vitest";
import {
  QUEST_FIELDS,
  MEMBER_WRAP_UP,
  TIM_WRAP_UP,
  SKIPPED_ANSWER,
  profileFields,
  questFieldsFor,
  questWrapUp,
  questPercent,
  filledCount,
  nextQuestField,
  isQuestFieldKey,
  renderQuestion,
  toQuestProfile,
  questRecord,
  splitAnswerList,
  CHOICE_FIELD_KEYS,
  birthdayFromParts,
  choiceLabel,
  classYearChoices,
  isChoiceFieldKey,
  isRecordConfirmKey,
  OPEN_TO_LABELS,
  type QuestProfile,
} from "../quest";

const ALUMNI = questFieldsFor(false);
const empty = (): QuestProfile => Object.fromEntries(ALUMNI.map((f) => [f.key, null])) as QuestProfile;

const baseUser = {
  firstName: "Ada",
  lastName: "Lovelace",
  email: null,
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

  it("asks alumni the required fields (name, email) first", () => {
    expect(ALUMNI[0]).toMatchObject({ key: "name", required: true });
    expect(ALUMNI[1]).toMatchObject({ key: "email", required: true });
    expect(ALUMNI.filter((f) => f.required).map((f) => f.key)).toEqual(["name", "email"]);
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
    expect(isQuestFieldKey("ethnicity")).toBe(false);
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

describe("renderQuestion with a value on file", () => {
  const field = (key: string) => QUEST_FIELDS.find((f) => f.key === key)!;

  it("says the class year and place on file, the way the name question does", () => {
    expect(renderQuestion(field("classYear"), { record: { classYear: "2020" } })).toBe("I have you down as class of 2020.  still right?");
    expect(renderQuestion(field("currentLocation"), { record: { currentLocation: "New York City, New York" }, placeOnRecord: true })).toBe(
      "last I heard you were in New York City, New York.  still there?",
    );
  });

  it("asks the plain question when nothing is on file or no place can be confirmed", () => {
    expect(renderQuestion(field("classYear"), {})).toBe(field("classYear").question);
    expect(renderQuestion(field("currentLocation"), { record: { currentLocation: "Somewhere" }, placeOnRecord: false })).toBe(
      field("currentLocation").question,
    );
  });

  it("does not read a dollar sign in the value as a replacement pattern", () => {
    expect(renderQuestion(field("hometown"), { record: { hometown: "Cash $& Town" } })).toContain("Cash $& Town");
  });

  it("drops 'and before that' when the current job question was skipped", () => {
    const past = field("pastWork");
    const profile = { work: SKIPPED_ANSWER } as QuestProfile;
    expect(renderQuestion(past, {}, profile)).toBe("any past jobs?  where were you, and roughly when did you leave?");
    expect(renderQuestion(past, {}, { work: "on file" } as QuestProfile)).toContain("and before that?");
    expect(renderQuestion(past)).toContain("and before that?");
  });
});

describe("done lines", () => {
  it("all end in punctuation so the next question reads as its own sentence", () => {
    for (const f of QUEST_FIELDS) expect(f.done, f.key).toMatch(/[.!?]$/);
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
    expect(questPercent(p)).toBe(Math.round(100 / ALUMNI.length));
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
    for (const f of ALUMNI) p[f.key] = f.required ? "x" : SKIPPED_ANSWER;
    expect(nextQuestField(p)).toBeNull();
  });
});

describe("toQuestProfile", () => {
  it("does not count a value on record until its key is confirmed", () => {
    const profile = toQuestProfile({
      user: { ...baseUser, classYear: 2019, hometown: "Austin", majors: ["Computer Science"], birthday: "2001-06-05" },
      confirmed: [],
    });
    expect(profile.classYear).toBeNull();
    expect(profile.hometown).toBeNull();
    expect(profile.majors).toBeNull();
    expect(profile.birthday).toBeNull();
    expect(filledCount(profile)).toBe(0);
  });

  it("fills a field from the record once it is confirmed", () => {
    const profile = toQuestProfile({
      user: { ...baseUser, classYear: 2019, majors: ["Computer Science", "Studio Art"] },
      confirmed: ["classYear", "majors", "minors"],
    });
    expect(profile.classYear).toBe("2019");
    expect(profile.majors).toBe("Computer Science, Studio Art");
    expect(profile.minors).toBe("none");
  });

  it("fills the name and the contact email once confirmed", () => {
    const user = { ...baseUser, email: "ada@dartmouth.edu" };
    const before = toQuestProfile({ user, confirmed: [] });
    expect(before.name).toBeNull();
    expect(before.email).toBeNull();
    const after = toQuestProfile({ user, confirmed: ["name", "email", "history", "openTo"] });
    expect(after.name).toBe("Ada Lovelace");
    expect(after.email).toBe("ada@dartmouth.edu");
    expect(after.history).toBe("confirmed");
    expect(after.openTo).toBe("confirmed");
  });

  it("reads stored skips as done, counts them, and never skips a required field", () => {
    const keys = QUEST_FIELDS.map((f) => f.key);
    const profile = toQuestProfile({ user: baseUser, confirmed: [], skipped: keys });
    expect(profile.classYear).toBe(SKIPPED_ANSWER);
    expect(profile.name).toBeNull();
    expect(profile.email).toBeNull();
    expect(nextQuestField(profile)?.key).toBe("name");
    expect(filledCount(profile)).toBe(ALUMNI.filter((f) => !f.required).length);
  });

  it("keeps a confirmed answer over a stored skip", () => {
    const profile = toQuestProfile({
      user: { ...baseUser, classYear: 2019 },
      confirmed: ["classYear"],
      skipped: ["classYear"],
    });
    expect(profile.classYear).toBe("2019");
  });

  it("counts work and the job before only when confirmed", () => {
    expect(toQuestProfile({ user: baseUser, confirmed: [] }).work).toBeNull();
    expect(toQuestProfile({ user: baseUser, confirmed: ["work"] }).work).toBe("on file");
    expect(toQuestProfile({ user: baseUser, confirmed: [] }).pastWork).toBeNull();
    expect(toQuestProfile({ user: baseUser, confirmed: ["pastWork"] }).pastWork).toBe("on file");
  });
});

describe("questRecord", () => {
  it("lists what the record has as text and leaves empty fields out", () => {
    const record = questRecord(
      {
        ...baseUser,
        classYear: 2022,
        birthday: "2001-06-05",
        majors: ["Computer Science"],
        currentLocationCity: "Brooklyn",
        currentLocationRegion: "New York",
      },
      { current: "Designer at Google", past: null },
    );
    expect(record).toEqual({
      classYear: "2022",
      birthday: "06/05/2001",
      majors: "Computer Science",
      currentLocation: "Brooklyn, New York",
      work: "Designer at Google",
    });
  });
});

describe("lab greeting question", () => {
  it("asks for a lab greeting just before the last question, and confirms one on record", () => {
    const keys = QUEST_FIELDS.map((f) => f.key);
    expect(keys.indexOf("labGreeting")).toBe(keys.indexOf("openTo") - 1);
    expect(questRecord({ ...baseUser, labGreeting: " Hey there! " }, { current: null, past: null })).toEqual({ labGreeting: "Hey there!" });
    expect(isRecordConfirmKey("labGreeting")).toBe(true);
    expect(choiceLabel("labGreeting", { confirm: true }, undefined, "Hey there!")).toBe(choiceLabel("funFact", { confirm: true }, undefined, "Hey there!"));
  });
});

describe("choice fields", () => {
  it("offers a reply UI to every question that can be answered by tapping", () => {
    expect([...CHOICE_FIELD_KEYS]).toEqual(
      expect.arrayContaining(["name", "email", "classYear", "currentLocation", "hometown", "history", "dietaryRestrictions", "openTo", "work"]),
    );
    expect(isChoiceFieldKey("personalSite")).toBe(true);
    expect(isChoiceFieldKey("bogus")).toBe(false);
  });

  it("only lets fields with a value on record be confirmed in place", () => {
    expect(isRecordConfirmKey("classYear")).toBe(true);
    expect(isRecordConfirmKey("name")).toBe(false);
    expect(isRecordConfirmKey("openTo")).toBe(false);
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
    expect(choiceLabel("dietaryRestrictions", { items: ["Vegan", "No peanuts"] })).toBe("Vegan, No peanuts");
    expect(choiceLabel("openTo", { coffeeChats: true, mentoring: true })).toBe("coffee chats, mentoring");
    expect(choiceLabel("openTo", {})).toBe("none right now");
    expect(choiceLabel("classYear", { confirm: true })).toBe("yep");
    expect(choiceLabel("classYear", { confirm: true }, undefined, "2020")).toBe("yep, 2020");
    expect(choiceLabel("hometown", { label: "Austin, Texas" })).toBe("Austin, Texas");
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
    expect(toQuestProfile({ user, confirmed: [] }).dietaryRestrictions).toBeNull();
    expect(toQuestProfile({ user, confirmed: ["dietaryRestrictions"] }).dietaryRestrictions).toBe("none");
    expect(
      toQuestProfile({ user: { ...user, dietaryRestrictions: "Vegan" }, confirmed: ["dietaryRestrictions"] }).dietaryRestrictions,
    ).toBe("Vegan");
  });

  it("no longer offers Partner referrals in Tim's open to labels", () => {
    expect(OPEN_TO_LABELS.map(([key]) => key)).not.toContain("partnerReferrals");
  });
});

describe("the quest for current members", () => {
  const MEMBER_KEYS = [
    "name", "pronouns", "classYear", "currentLocation", "majors", "minors", "hometown", "birthday",
    "dietaryRestrictions", "linkedinUrl", "githubUsername", "phoneNumber", "personalSite", "labGreeting",
  ];

  it("asks a member about their whole member profile and nothing alumni only", () => {
    expect(questFieldsFor(true).map((f) => f.key)).toEqual(MEMBER_KEYS);
    for (const key of ["email", "work", "pastWork", "history", "funFact", "askMeAbout", "outsideOfWork", "openTo"]) {
      expect(questFieldsFor(true).map((f) => f.key)).not.toContain(key);
      expect(ALUMNI.map((f) => f.key)).toContain(key);
    }
    for (const key of ["pronouns", "githubUsername", "phoneNumber"]) expect(ALUMNI.map((f) => f.key)).not.toContain(key);
  });

  it("counts what's already on a member's profile as done, so Tim only asks the blanks", () => {
    const profile = toQuestProfile({
      user: { ...baseUser, classYear: 2027, hometown: "Austin", majors: ["Computer Science"], pronouns: "she/her" },
      confirmed: [],
      member: true,
    });
    expect(profileFields(profile).map((f) => f.key)).toEqual(MEMBER_KEYS);
    expect(profile).toMatchObject({ name: "Ada Lovelace", pronouns: "she/her", classYear: "2027", hometown: "Austin", majors: "Computer Science" });
    expect(profile.minors).toBeNull();
    expect(nextQuestField(profile)?.key).toBe("currentLocation");
    expect(filledCount(profile)).toBe(5);
    expect(questPercent(profile)).toBe(Math.round((5 / MEMBER_KEYS.length) * 100));
  });

  it("asks a member with no last name on file for their name", () => {
    const profile = toQuestProfile({ user: { ...baseUser, lastName: "" }, confirmed: [], member: true });
    expect(nextQuestField(profile)?.key).toBe("name");
  });

  it("reaches 100% when every member field is on file, with nothing left to ask", () => {
    const full = {
      ...baseUser, pronouns: "she/her", classYear: 2027, currentLocation: "Hanover", hometown: "Austin", birthday: "2004-06-05",
      majors: ["CS"], minors: ["Art"], dietaryRestrictions: "none", linkedinUrl: "https://linkedin.com/in/ada",
      githubUsername: "ada", phoneNumber: "6035550100", personalSite: "https://ada.dev", labGreeting: "hi!",
    };
    const profile = toQuestProfile({ user: full, confirmed: [], member: true });
    expect(questPercent(profile)).toBe(100);
    expect(nextQuestField(profile)).toBeNull();
  });

  it("keeps the alumni quest asking to confirm what's on record", () => {
    const profile = toQuestProfile({ user: { ...baseUser, hometown: "Austin" }, confirmed: [] });
    expect(profile.hometown).toBeNull();
    expect(profile.name).toBeNull();
    expect("pronouns" in profile).toBe(false);
  });

  it("words member questions for someone still at Dartmouth", () => {
    const majors = QUEST_FIELDS.find((f) => f.key === "majors")!;
    const dietary = QUEST_FIELDS.find((f) => f.key === "dietaryRestrictions")!;
    const greeting = QUEST_FIELDS.find((f) => f.key === "labGreeting")!;
    expect(renderQuestion(majors, { member: true })).toContain("what are you majoring in");
    expect(renderQuestion(majors)).toContain("what did you major in");
    expect(renderQuestion(dietary, { member: true })).toContain("lab events");
    expect(renderQuestion(greeting, { member: true })).not.toContain("alumni");
  });

  it("wraps up a member by saying they're good to go", () => {
    expect(questWrapUp({ member: true })).toBe(MEMBER_WRAP_UP);
    expect(MEMBER_WRAP_UP).toContain("good to go");
    expect(questWrapUp({})).toBe(TIM_WRAP_UP);
  });
});
