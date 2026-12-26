import { describe, expect, it } from "vitest";
import type { Question } from "~/types";
import { challengeKey, checkApplication, START_TERM_KEY, submitPlan } from "../apply-check";

const q = (key: string, over: Partial<Question> = {}, data: Record<string, unknown> = {}): Question =>
  ({ key, type: "text", required: true, data: { label: `Label ${key}`, ...data }, ...over }) as unknown as Question;
const domain = (id: string, name: string, questions: Question[]) => ({
  id,
  name,
  challenges: [{ challengeVersionId: `cv-${id}`, challengeName: name, description: null, questions }],
});
const base = (): Parameters<typeof checkApplication>[0] => ({
  formQuestions: [q("why")],
  answers: { why: "Because" },
  generalFrozen: false,
  startTermMissing: false,
  openDomainIds: ["eng", "des"],
  domains: [domain("eng", "Engineering", [q("repo")]), domain("des", "Design", [q("folio")])],
  hasChallenges: true,
  pickedChallengeByDomain: { eng: "cv-eng", des: "cv-des" },
  domainAnswers: { eng: { repo: "x" }, des: {} },
  continuedFrom: {},
  continuedQuestions: [],
  continuedAnswers: {},
});
const open = [
  { id: "eng", name: "Engineering", submitted: false },
  { id: "des", name: "Design", submitted: false },
];

describe("checkApplication", () => {
  it("lists what each domain is missing under the domain's name", () => {
    const check = checkApplication(base());
    expect(check.shared).toEqual([]);
    expect(check.byDomain).toEqual({
      eng: [],
      des: [{ key: "folio", part: "Design", partId: "domain-des", label: "Label folio", kind: "missing" }],
    });
  });

  it("asks for the start term and names the section a general question sits in", () => {
    const check = checkApplication({
      ...base(),
      startTermMissing: true,
      formQuestions: [q("why"), q("last", {}, { afterDomains: true })],
      answers: {},
    });
    expect(check.shared.map((i) => [i.key, i.part, i.partId])).toEqual([
      [START_TERM_KEY, "Start term", "setup"],
      ["why", "General", "general-before"],
      ["last", "Anything else", "general-after"],
    ]);
  });

  it("asks for a challenge before its questions", () => {
    const check = checkApplication({ ...base(), pickedChallengeByDomain: { eng: "cv-eng" } });
    expect(check.byDomain.des).toEqual([expect.objectContaining({ key: challengeKey("des"), label: "Choose a challenge" })]);
  });

  it("counts an answer over the word limit once and reports it by key", () => {
    const check = checkApplication({
      ...base(),
      formQuestions: [q("why", { type: "textarea" }, { maxWords: 1 })],
      answers: { why: "two words" },
    });
    expect(check.shared).toEqual([expect.objectContaining({ key: "why", kind: "too-long" })]);
    expect(Object.keys(check.wordCountErrors)).toEqual(["why"]);
  });

  it("skips general answers under review and checks a reused domain's own questions", () => {
    const check = checkApplication({
      ...base(),
      generalFrozen: true,
      answers: {},
      continuedFrom: { des: "Fall" },
      continuedQuestions: [q("still")],
    });
    expect(check.shared).toEqual([]);
    expect(check.byDomain.des.map((i) => i.key)).toEqual(["still"]);
  });
});

describe("submitPlan", () => {
  it("sends the finished domain and names it on the button", () => {
    const plan = submitPlan(checkApplication(base()), open);
    expect(plan).toMatchObject({ sendIds: ["eng"], leftOut: ["Design"], label: "Submit Engineering", blocked: null });
    expect(plan.summary).toBe("1 answer is missing. You can submit Engineering now and finish Design later, before it closes.");
  });

  it("sends everything once every domain is finished", () => {
    const plan = submitPlan(checkApplication({ ...base(), domainAnswers: { eng: { repo: "x" }, des: { folio: "y" } } }), open);
    expect(plan).toMatchObject({ sendIds: ["eng", "des"], leftOut: [], label: "Submit application", blocked: null });
  });

  it("sends nothing while a general answer is missing", () => {
    const plan = submitPlan(checkApplication({ ...base(), answers: {} }), open);
    expect(plan.sendIds).toEqual([]);
    expect(plan.blocked).toBeTruthy();
  });

  it("says Submit changes when only submitted domains would go", () => {
    const plan = submitPlan(checkApplication(base()), [{ ...open[0], submitted: true }, open[1]]);
    expect(plan).toMatchObject({ sendIds: ["eng"], label: "Submit changes" });
  });

  it("sends nothing while a submitted domain is missing an answer", () => {
    const plan = submitPlan(checkApplication(base()), [open[0], { ...open[1], submitted: true }]);
    expect(plan).toMatchObject({
      sendIds: [],
      blocked: "Finish the submitted answers for Design first",
      summary: "1 answer is missing.",
    });
  });

  it("is blocked with no open domain", () => {
    expect(submitPlan(checkApplication({ ...base(), openDomainIds: [] }), []).blocked).toBe("Pick a domain that is still open");
  });

  describe("bringing back a closed domain that was sent", () => {
    it("can be submitted with nothing open", () => {
      expect(submitPlan(checkApplication({ ...base(), openDomainIds: [] }), [], ["Development"])).toEqual({
        sendIds: [],
        leftOut: [],
        label: "Submit application",
        summary: "Development goes back into review as you sent it.",
        blocked: null,
      });
    });

    it("doesn't wait for an unfinished open domain", () => {
      const plan = submitPlan(checkApplication({ ...base(), openDomainIds: ["des"] }), [open[1]], ["Development", "Product"]);
      expect(plan).toMatchObject({ sendIds: [], leftOut: ["Design"], label: "Submit application", blocked: null });
      expect(plan.summary).toBe(
        "1 answer is missing. Development and Product go back into review as you sent them. You can finish Design later, before it closes.",
      );
    });

    it("still waits for the start term", () => {
      const plan = submitPlan(checkApplication({ ...base(), openDomainIds: [], startTermMissing: true }), [], ["Development"]);
      expect(plan.blocked).toBe("Finish the answers listed here first");
    });
  });
});
