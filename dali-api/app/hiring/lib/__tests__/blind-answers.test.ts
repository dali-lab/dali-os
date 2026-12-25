import { describe, expect, it } from "vitest";
import type { Question } from "~/types";
import { blindAnswers, HIDDEN_ANSWER, identityMask, isIdentifyingQuestion, linkAnswer, maskProse } from "~/hiring/lib/blind-answers";

const q = (type: Question["type"], label: string, data: Partial<Question["data"]> = {}): Question =>
  ({ key: label, required: false, type, data: { label, ...data } }) as Question;

const mask = identityMask({
  firstName: "Will",
  lastName: "O'Dell",
  netId: "f00abc1",
  githubUsername: "willod",
  phoneNumber: "+1 603 555 0199",
});

describe("isIdentifyingQuestion", () => {
  it.each([
    ["text", "First and Last Name"],
    ["text", "Name"],
    ["text", "What’s your name?"],
    ["text", "Dartmouth Net ID"],
    ["text", "NetID"],
    ["text", "Pronouns"],
    ["email", "Where can we reach you?"],
    ["text", "Email address"],
    ["select", "Graduation Year"],
    ["select", "Class year"],
    ["text", "Phone number"],
    ["file", "Upload a headshot"],
    ["text", "LinkedIn"],
  ] as const)("hides a %s question asking %s", (type, label) => {
    expect(isIdentifyingQuestion(q(type, label))).toBe(true);
  });

  it.each([
    ["textarea", "Why do you want to join DALI?"],
    ["text", "Name a product you love"],
    ["text", "Project name"],
    ["textarea", "Write an email to a partner who missed a deadline"],
    ["select", "How many classes are you taking?"],
    ["github_url", "GitHub repository"],
    ["file", "Resume"],
  ] as const)("keeps a %s question asking %s", (type, label) => {
    expect(isIdentifyingQuestion(q(type, label))).toBe(false);
  });

  it("hides a question filled in from the applicant's own name or email whatever its label", () => {
    expect(isIdentifyingQuestion(q("text", "Tell us", { prefill: "me.name" }))).toBe(true);
    expect(isIdentifyingQuestion(q("text", "Tell us", { prefill: "me.email" }))).toBe(true);
  });
});

describe("identityMask", () => {
  it("masks names, NetID, handle, phone and any email without moving the rest of the text", () => {
    const text = "I'm Will O'Dell (F00ABC1, willod). Call 603-555-0199 or me@home.example, says WILL.";
    const masked = mask(text);
    expect(masked).toHaveLength(text.length);
    expect(masked).not.toMatch(/will|o'dell|f00abc1|555|home/i);
    expect(masked).toMatch(/^I'm •+ .*Call •+ or •+, says ••••\.$/);
  });

  it("leaves ordinary words that match a first name", () => {
    expect(mask("I will be willing. Goodwill matters.")).toBe("I will be willing. Goodwill matters.");
  });

  it("leaves links whole so they still open", () => {
    expect(mask("See https://willod.dev/Will for Will")).toBe("See https://willod.dev/Will for ••••");
  });

  it("does nothing but hide emails when we know nothing about the applicant", () => {
    expect(identityMask({})("Ada, a@b.example")).toBe("Ada, •••••••••••");
  });
});

describe("maskProse", () => {
  it("masks prose at any depth and leaves ids, names of staff, dates and numbers alone", () => {
    const at = new Date("2026-10-01T00:00:00Z");
    expect(
      maskProse({ id: "Will", reviewer: { firstName: "Will" }, at, score: 3, blocks: [{ text: "Will did well" }] }, mask),
    ).toEqual({ id: "Will", reviewer: { firstName: "Will" }, at, score: 3, blocks: [{ text: "•••• did well" }] });
  });
});

describe("linkAnswer", () => {
  it("accepts an answer that is just a link and only ever returns http addresses", () => {
    expect(linkAnswer("text", " willod.dev/work ")).toBe("https://willod.dev/work");
    expect(linkAnswer("github_url", "https://github.com/willod")).toBe("https://github.com/willod");
    expect(linkAnswer("text", "javascript:alert(1)")).toBeNull();
    expect(linkAnswer("textarea", "I used Node.js")).toBeNull();
    expect(linkAnswer("text", "Node.js")).toBeNull();
    expect(linkAnswer("select", "https://willod.dev")).toBeNull();
  });
});

describe("blindAnswers", () => {
  const run = (questions: Question[], answers: unknown) =>
    blindAnswers(questions, answers, { mask, href: ({ questionKey, index, name }) => `/a/${questionKey}/${index}/${name}` });

  it("says an identifying answer is hidden, and leaves a blank one blank", () => {
    const out = run([q("email", "Email"), q("text", "Pronouns")], { Email: "w@x.example" });
    expect(out.answers).toEqual({ Email: HIDDEN_ANSWER });
    expect(out.questions.map((x) => x.type)).toEqual(["text", "text"]);
  });

  it("gives each upload a neutral name", () => {
    const answers = { Work: JSON.stringify(["uploads/x/Will_Resume.PDF", "uploads/x/ODell.png"]) };
    expect(JSON.parse(run([q("file", "Work")], answers).answers.Work)).toEqual([
      "/a/Work/0/File-1.pdf",
      "/a/Work/1/File-2.png",
    ]);
  });

  it("drops answers to questions the form no longer has or never showed the applicant", () => {
    const hidden = q("text", "Follow up", {
      showIf: { match: "all", conditions: [{ questionKey: "Pick", op: "is", values: ["Yes"] }] },
    });
    const out = run([q("select", "Pick"), hidden], { Pick: "No", "Follow up": "Will", gone: "Will O'Dell" });
    expect(out.answers).toEqual({ Pick: "No" });
    expect(out.questions.map((x) => x.key)).toEqual(["Pick"]);
  });

  it("copes with an application that has no answers", () => {
    expect(run([q("text", "Why?")], null).answers).toEqual({});
  });
});
