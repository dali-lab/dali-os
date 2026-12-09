import { describe, it, expect } from "vitest";
import {
  canAcceptAfterCycle,
  checkAnswers,
  checkApplicant,
  isDartmouthEmail,
  blankRequiredLabels,
  type ApplicantFacts,
  type ExistingDomainApplication,
} from "~/hiring/lib/post-cycle-accept";
import type { Question } from "~/types";

const domain = (over: Partial<ExistingDomainApplication>): ExistingDomainApplication => ({
  domainId: "dom-ux",
  domainName: "UI/UX Design",
  released: null,
  pendingFinal: false,
  open: true,
  ...over,
});
const facts = (over: Partial<ApplicantFacts> = {}): ApplicantFacts => ({
  firstName: "Ada",
  isMember: false,
  application: null,
  ...over,
});

describe("canAcceptAfterCycle", () => {
  it.each([
    ["Students", "UnderReview", true],
    ["Students", "Completed", true],
    ["Students", "Open", false],
    ["Students", "Draft", false],
    ["Interns", "Completed", false],
    ["LabMembers", "Completed", false],
  ])("%s cycle in %s → %s", (applicants, status, expected) => {
    expect(canAcceptAfterCycle({ applicants, status })).toBe(expected);
  });
});

describe("checkApplicant", () => {
  it("lets a new person through with no notes", () => {
    expect(checkApplicant(facts(), "dom-ux")).toEqual({ blocked: null, notes: [] });
  });

  it("blocks a member", () => {
    expect(checkApplicant(facts({ isMember: true }), "dom-ux").blocked).toBe("Ada is already a DALI member.");
  });

  it("blocks someone accepted into any domain this cycle", () => {
    const f = facts({
      application: { submitted: true, domains: [domain({ domainId: "dom-fs", domainName: "Fullstack", released: "Accepted" })] },
    });
    expect(checkApplicant(f, "dom-ux").blocked).toBe("Ada was already accepted into Fullstack this cycle.");
  });

  it("sends a waitlisted applicant to Waitlists", () => {
    const f = facts({ application: { submitted: true, domains: [domain({ released: "Waitlisted" })] } });
    expect(checkApplicant(f, "dom-ux").blocked).toBe(
      "Ada is on the UI/UX Design waitlist. Accept them from Waitlists instead.",
    );
  });

  it("blocks a released rejection or a decision waiting to release in the picked domain", () => {
    const rejected = facts({ application: { submitted: true, domains: [domain({ released: "Rejected" })] } });
    expect(checkApplicant(rejected, "dom-ux").blocked).toBe(
      "Ada already has a released Rejected decision in UI/UX Design this cycle.",
    );
    const pending = facts({ application: { submitted: true, domains: [domain({ pendingFinal: true })] } });
    expect(checkApplicant(pending, "dom-ux").blocked).toBe(
      "Ada already has a decision in UI/UX Design waiting in Decisions to release.",
    );
  });

  it("notes a draft, other decisions that stay, and open siblings that close", () => {
    const f = facts({
      application: {
        submitted: false,
        domains: [
          domain({ domainId: "dom-fs", domainName: "Fullstack", released: "Rejected", open: false }),
          domain({ domainId: "dom-pm", domainName: "Product", open: true }),
        ],
      },
    });
    expect(checkApplicant(f, "dom-ux")).toEqual({
      blocked: null,
      notes: [
        "Ada started an application this cycle but didn't submit. Their saved answers are filled in.",
        "Ada was rejected from Fullstack this cycle. That decision stays as it is.",
        "Accepting closes their Product application, like any acceptance.",
      ],
    });
  });

  it("falls back to a generic name", () => {
    expect(checkApplicant(facts({ firstName: "", isMember: true }), null).blocked).toBe(
      "This person is already a DALI member.",
    );
  });
});

const short = (key: string, required = true, extra: Record<string, unknown> = {}): Question =>
  ({ key, type: "text", required, data: { label: key.toUpperCase(), ...extra } }) as unknown as Question;

describe("checkAnswers", () => {
  it("passes when every required question is answered", () => {
    expect(checkAnswers([short("a"), short("b", false)], { a: "yes" })).toEqual({ ok: true });
  });

  it("lets required questions stay blank and lists them", () => {
    const skills = { key: "skills", type: "skills_rating", required: true, data: { label: "Rate your skills", options: ["Figma"] } } as unknown as Question;
    expect(checkAnswers([short("a"), skills], { a: "yes" })).toEqual({ ok: true });
    expect(blankRequiredLabels([short("a"), skills, short("c", false)], { a: "yes" })).toEqual(["Rate your skills"]);
  });

  it("doesn't count a hidden required question as blank", () => {
    const gate = { key: "gate", type: "radio", required: false, data: { label: "Gate", options: ["Yes", "No"] } } as unknown as Question;
    const shown = short("followup", true, { showIf: { questionKey: "gate", op: "is", value: "Yes" } });
    expect(blankRequiredLabels([gate, shown], { gate: "No" })).toEqual([]);
    expect(blankRequiredLabels([gate, shown], { gate: "Yes" })).toEqual(["FOLLOWUP"]);
  });

  it("keeps an answer over its word limit as written", () => {
    const essay = short("essay", true, { maxWords: 3 });
    const answers = { essay: "one two three four five" };
    expect(checkAnswers([essay], answers)).toEqual({ ok: true });
    expect(answers.essay).toBe("one two three four five");
  });

  it("still checks formats", () => {
    const mail = { key: "mail", type: "email", required: false, data: { label: "Email" } } as unknown as Question;
    expect(checkAnswers([mail], { mail: "not an email" })).toMatchObject({ ok: false });
  });
});

describe("checkAnswers with file questions", () => {
  const resume = { key: "resume", type: "file", required: true, data: { label: "Resume" } } as unknown as Question;

  it("accepts a file uploaded to the question", () => {
    expect(checkAnswers([resume], { resume: "uploads/applications/resume/0b4c-cv.pdf" })).toEqual({ ok: true });
  });

  it.each([
    ["another question's upload", "uploads/applications/portfolio/0b4c-cv.pdf"],
    ["a Drive file", "uploads/drive-files/0b4c-cv.pdf"],
    ["a path that climbs out", "uploads/applications/resume/../portfolio/cv.pdf"],
  ])("rejects %s", (_label, key) => {
    expect(checkAnswers([resume], { resume: key })).toEqual({
      ok: false,
      error: `"Resume": a file didn't upload. Add it again.`,
    });
  });

  it("keeps a file already on their application", () => {
    const stored = { resume: "uploads/older-scheme/cv.pdf" };
    expect(checkAnswers([resume], { resume: "uploads/older-scheme/cv.pdf" }, stored)).toEqual({ ok: true });
  });

  it("lets a required file question stay blank", () => {
    expect(checkAnswers([resume], {})).toEqual({ ok: true });
  });
});

describe("isDartmouthEmail", () => {
  it.each([
    ["ada.park.30@dartmouth.edu", true],
    [" Ada.Park.30@Dartmouth.EDU ", true],
    ["ada@dali.dartmouth.edu", false],
    ["ada@gmail.com", false],
    ["@dartmouth.edu", false],
  ])("%s → %s", (email, expected) => {
    expect(isDartmouthEmail(email)).toBe(expected);
  });
});
