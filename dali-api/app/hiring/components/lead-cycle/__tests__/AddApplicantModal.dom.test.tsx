// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach } from "vitest";
import { act } from "react";
import { renderDom, click, getButton, typeInto } from "~/test-utils/render";
import { AddApplicantModal } from "../AddApplicantModal";
import type { DecisionListContext } from "../DecisionsTab";

const q = (key: string, label: string, type = "text") => ({ key, type, required: true, data: { label } });

const FORM = {
  cycle: { id: "c1", name: "Winter 2027", status: "Completed" },
  domains: [
    {
      id: "dom-ux",
      name: "UI/UX Design",
      challenges: [{ formId: "form-ux", name: "UI/UX challenge", versionId: "fv-ux", questions: [q("link", "Your mockups")] }],
    },
  ],
  startTerms: [],
  general: { versionId: "fv-app-7", questions: [q("study", "What are you studying?"), q("why", "Why DALI?", "textarea")] },
  emailProblem: null,
};

const newPerson = {
  hasAccount: false,
  firstName: "",
  lastName: "",
  facts: { firstName: "", isMember: false, application: null },
  answers: {},
  domainAnswers: {},
  startTermId: null,
  general: null,
};

const ctx: DecisionListContext = {
  cycleId: "c1",
  tab: "decisions",
  confidentialityRequired: null,
  hiringEmails: { "decision:Accepted": { subject: "Welcome {{firstName}}", body: "You're in, {{firstName}}." } },
  termId: "t-26F",
  startTermIds: [],
  startTermCandidates: [{ id: "t-26F", code: "26F", sortKey: 1 }],
  offerRespondBy: null,
  waitlistRespondBy: null,
  activeRoundInterviewRoundId: null,
  slotFor: (d) => `decision:${d.type}` as never,
};

let posted: Record<string, unknown> | null;
function stubFetch(lookup: Record<string, unknown> = newPerson, form: Record<string, unknown> = FORM) {
  posted = null;
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string, init?: RequestInit) => {
      if (init?.method === "POST") {
        posted = JSON.parse(init.body as string);
        return new Response(JSON.stringify({ ok: true }), { status: 201 });
      }
      if (url.includes("?email=")) return new Response(JSON.stringify({ applicant: lookup }));
      return new Response(JSON.stringify(form));
    }),
  );
}

async function settle() {
  await act(async () => {
    await new Promise((r) => setTimeout(r, 0));
  });
}

async function mount() {
  const onAccepted = vi.fn();
  renderDom(<AddApplicantModal ctx={ctx} onClose={() => {}} onAccepted={onAccepted} />);
  await settle();
  return { onAccepted };
}

const text = () => document.body.textContent ?? "";
function fieldNamed(label: string): HTMLInputElement | HTMLTextAreaElement {
  const caption = [...document.querySelectorAll("label, span")].find((el) => el.textContent?.replace(/\*/g, "").trim() === label);
  const scope = caption?.closest("label.os-field-group") ?? caption?.parentElement;
  const input = scope?.querySelector("input, textarea");
  if (!input) throw new Error(`field "${label}" not found`);
  return input as HTMLInputElement | HTMLTextAreaElement;
}
async function blur(el: Element) {
  await act(async () => {
    el.dispatchEvent(new FocusEvent("focusout", { bubbles: true }));
  });
  await settle();
}
async function pickDomain() {
  click(document.querySelector('[aria-label="Domain"]')!);
  click([...document.querySelectorAll('[role="option"]')].find((o) => o.textContent?.includes("UI/UX Design"))!);
  await settle();
}
async function enterPerson() {
  typeInto(fieldNamed("Dartmouth email"), "ada.park.30@dartmouth.edu");
  await blur(fieldNamed("Dartmouth email"));
  typeInto(fieldNamed("First name"), "Ada");
  typeInto(fieldNamed("Last name"), "Park");
}
const review = () => getButton(document.body, "Review and accept");

beforeEach(() => vi.unstubAllGlobals());

describe("AddApplicantModal", () => {
  it("asks the questions of the cycle's own application form and the picked domain's challenge", async () => {
    stubFetch();
    await mount();
    expect(text()).toContain("What are you studying?");
    expect(text()).toContain("Why DALI?");
    expect(text()).not.toContain("Your mockups");
    await pickDomain();
    expect(text()).toContain("UI/UX Design challenge");
    expect(text()).toContain("Your mockups");
  });

  it("offers an upload for a file question on the form", async () => {
    stubFetch(newPerson, {
      ...FORM,
      general: { versionId: "fv-app-7", questions: [{ key: "resume", type: "file", required: true, data: { label: "Resume", accept: ".pdf" } }] },
    });
    await mount();
    expect(text()).toContain("Resume");
    const input = document.querySelector('input[type="file"]') as HTMLInputElement | null;
    expect(input).not.toBeNull();
    expect(input!.accept).toBe(".pdf");
  });

  it("switches to the form version a started application is pinned to, with its answers filled in", async () => {
    stubFetch({
      ...newPerson,
      hasAccount: true,
      firstName: "Ada",
      lastName: "Park",
      facts: { firstName: "Ada", isMember: false, application: { submitted: false, domains: [] } },
      answers: { major: "Computer Science" },
      general: { versionId: "fv-app-2", questions: [q("major", "What's your major?")] },
    });
    await mount();
    typeInto(fieldNamed("Dartmouth email"), "ada.park.30@dartmouth.edu");
    await blur(fieldNamed("Dartmouth email"));
    expect(text()).toContain("What's your major?");
    expect(text()).not.toContain("What are you studying?");
    expect((fieldNamed("What's your major?") as HTMLInputElement).value).toBe("Computer Science");
    expect((fieldNamed("First name") as HTMLInputElement).value).toBe("Ada");
    expect(text()).toContain("They already have a DALI OS account.");
  });

  it("keeps Review and accept off until the note is in, then confirms and posts", async () => {
    stubFetch();
    const { onAccepted } = await mount();
    await enterPerson();
    expect(text()).toContain("No DALI OS account yet. One is made when you accept.");
    await pickDomain();
    typeInto(fieldNamed("What are you studying?"), "Computer Science");
    typeInto(fieldNamed("Why DALI?"), "Small teams");
    typeInto(fieldNamed("Your mockups"), "https://example.com/mockups");
    expect(review().getAttribute("aria-disabled")).toBe("true");
    typeInto(fieldNamed("Why they're being accepted after the cycle"), "UI/UX was short.");
    expect(review().hasAttribute("aria-disabled")).toBe(false);

    click(review());
    expect(text()).toContain("Accept Ada Park into UI/UX Design?");
    expect(text()).toContain("This emails Ada their acceptance right now. It can't be undone.");
    expect(text()).toContain("They become a UI/UX Design member starting 26F.");
    expect(text()).toContain("The Accepted email goes to ada.park.30@dartmouth.edu with their sign-in details.");
    expect(text()).toContain("The cycle's status stays Done.");
    expect(text()).not.toContain("Left blank");

    click(getButton(document.body, "Accept and send"));
    await settle();
    expect(posted).toMatchObject({
      email: "ada.park.30@dartmouth.edu",
      domainId: "dom-ux",
      challengeFormId: "form-ux",
      answers: { study: "Computer Science", why: "Small teams" },
      challengeAnswers: { link: "https://example.com/mockups" },
      note: "UI/UX was short.",
    });
    expect(onAccepted).toHaveBeenCalledWith("Ada Park");
  });

  it("lets required questions stay blank and lists them before accepting", async () => {
    stubFetch(newPerson, {
      ...FORM,
      domains: [{ ...FORM.domains[0], challenges: [] }],
      general: {
        versionId: "fv-app-7",
        questions: [
          { key: "why", type: "textarea", required: true, data: { label: "Why DALI?", maxWords: 3 } },
          { key: "skills", type: "skills_rating", required: true, data: { label: "Rate your skills", options: ["Figma"] } },
          q("study", "What are you studying?"),
        ],
      },
    });
    await mount();
    await enterPerson();
    await pickDomain();
    typeInto(fieldNamed("Why DALI?"), "I love rectangles and the teams that build with them.");
    typeInto(fieldNamed("Why they're being accepted after the cycle"), "Short.");
    expect(review().hasAttribute("aria-disabled")).toBe(false);
    click(review());
    expect(text()).toContain("Left blank: Rate your skills, What are you studying?");
    expect(text()).not.toContain("?.");
    click(getButton(document.body, "Accept and send"));
    await settle();
    expect(posted?.answers).toEqual({ why: "I love rectangles and the teams that build with them." });
  });

  it("Back returns to the filled-in form", async () => {
    stubFetch({ ...newPerson }, { ...FORM, domains: [{ ...FORM.domains[0], challenges: [] }] });
    await mount();
    await enterPerson();
    await pickDomain();
    typeInto(fieldNamed("What are you studying?"), "CS");
    typeInto(fieldNamed("Why DALI?"), "Teams");
    typeInto(fieldNamed("Why they're being accepted after the cycle"), "Short.");
    click(review());
    click(getButton(document.body, "Back"));
    expect((fieldNamed("What are you studying?") as HTMLInputElement).value).toBe("CS");
    expect(posted).toBeNull();
  });

  it("shows why a member can't be added and keeps Review and accept off", async () => {
    stubFetch({ ...newPerson, hasAccount: true, facts: { firstName: "Ada", isMember: true, application: null } });
    await mount();
    await enterPerson();
    await pickDomain();
    expect(text()).toContain("Ada is already a DALI member.");
    expect(review().getAttribute("aria-disabled")).toBe("true");
  });

  it("says when there's no Accepted email", async () => {
    stubFetch(newPerson, { ...FORM, emailProblem: "There's no Accepted email yet. Write one on the Setup tab before accepting anyone." });
    await mount();
    expect(text()).toContain("There's no Accepted email yet.");
    expect(review().getAttribute("aria-disabled")).toBe("true");
  });
});
