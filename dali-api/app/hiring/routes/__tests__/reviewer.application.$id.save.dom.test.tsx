// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, createElement, type ReactNode } from "react";
import { createRoutesStub, Link } from "react-router";
import { renderDom } from "~/test-utils/render";

const toastError = vi.hoisted(() => vi.fn());
vi.mock("~/lib/db.server");
vi.mock("~/components/ui/toast", () => ({ useToast: () => ({ error: toastError, success: vi.fn() }) }));
vi.mock("~/hiring/components/ApplicationViewer", () => ({ ApplicationViewer: () => null }));
vi.mock("~/components/collab/PresenceProvider", () => ({ PresenceProvider: ({ children }: { children: ReactNode }) => children }));
vi.mock("~/components/collab/PresenceBar", () => ({ PresenceBar: () => null }));
vi.mock("~/components/doc", () => ({ DocEditor: () => null }));
vi.mock("~/hiring/components/ApplicantEmailPanel", () => ({ ApplicantEmailPanel: () => null }));
vi.mock("~/education/components/EducationEngagementPanel", () => ({ EducationEngagementPanel: () => null }));
vi.mock("~/hiring/components/ApplicationEventsPanel", () => ({ ApplicationEventsPanel: () => null }));
vi.mock("~/hiring/components/PriorApplicationsPanel", () => ({ PriorApplicationsPanel: () => null }));

const { default: ReviewerApplicationReview, clientAction } = await import("~/hiring/routes/reviewer.application.$id");

const page = {
  application: {
    id: "app-1",
    user: { firstName: "Applicant 4", lastName: "" },
    applicationCycle: { id: "cy-1", name: "26F", generalRubricVersion: null, hasChallenges: false, domains: [] },
    applicationFormVersion: { questions: [] },
    domainApplications: [],
  },
  reviewer: { id: "rev-1" },
  existingReview: { id: "r1", updatedAt: "2026-10-01T12:00:00Z", submittedAt: null, scores: {}, annotations: [], overallRecommendation: null },
  educationEngagement: [],
  hiringEventEngagement: [],
  priorApplications: [],
  emailEngagement: null,
  blinded: true,
  collabToken: null,
  userName: "Reviewer",
  currentUserId: "u-1",
  presencePhotoUrl: null,
  presenceSubtitle: null,
  referenceLabels: {},
  domainClosed: false,
  upNext: { left: 0, next: null },
};

const rubric = (...labels: string[]) => ({
  ...page.application,
  applicationCycle: {
    ...page.application.applicationCycle,
    generalRubricVersion: { criteria: labels.map((label) => ({ key: label, label, maxScore: 5 })) },
  },
});

type Outcome = { saved: boolean; submitted?: boolean } | Error;
let answerSave: (outcome: Outcome) => void;
let saves = 0;
const fetchMock = vi.fn();

async function open(over: Record<string, unknown> = {}) {
  const Stub = createRoutesStub([
    {
      path: "/",
      Component: ReviewerApplicationReview as never,
      loader: () => ({ ...page, ...over }),
      action: () =>
        clientAction({
          serverAction: () => {
            saves++;
            return new Promise((resolve, reject) => {
              answerSave = (o) => (o instanceof Error ? reject(o) : resolve(o));
            });
          },
        } as never) as never,
    },
  ]);
  const { container } = renderDom(createElement(Stub, { initialEntries: ["/"] }));
  await tick();
  return container;
}

const tick = (ms = 0) => act(async () => void (await vi.advanceTimersByTimeAsync(ms)));
const status = (el: HTMLElement) => el.querySelector("[data-save-state]")?.getAttribute("data-save-state");
const pick = (el: HTMLElement, value: string) =>
  act(async () => choice(el, value).click());
const choice = (el: HTMLElement, label: string, group = "Recommendation") =>
  [...el.querySelectorAll<HTMLButtonElement>(`[role="radiogroup"][aria-label="${group}"] [role="radio"]`)].find(
    (b) => b.textContent === label,
  )!;
const press = (el: HTMLElement, label: string) =>
  act(async () => [...el.querySelectorAll("button")].find((b) => b.textContent === label)!.click());
const answer = async (outcome: Outcome) => {
  answerSave(outcome);
  await tick(10);
};

beforeEach(() => {
  vi.useFakeTimers();
  saves = 0;
  toastError.mockClear();
  fetchMock.mockReset().mockResolvedValue({ ok: true, json: async () => ({}) });
  vi.stubGlobal("fetch", fetchMock);
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe("what a reviewer is told about saving", () => {
  it("says Saved only once the server has answered", async () => {
    const el = await open();
    await pick(el, "Hire");
    expect(status(el)).toBe("saving");
    await tick(5000);
    expect([saves, status(el)]).toEqual([1, "saving"]);
    await answer({ saved: true });
    expect(status(el)).toBe("saved");
  });

  it.each([
    ["the server refused it", { saved: false }],
    ["it never reached the server", new TypeError("Failed to fetch")],
  ])("says a save did not go through when %s, keeps the choice, and can try again", async (_why, outcome) => {
    const el = await open();
    await pick(el, "Hire");
    await tick(1000);
    await answer(outcome);
    expect(status(el)).toBe("error");
    expect(choice(el, "Hire").getAttribute("aria-checked")).toBe("true");
    await press(el, "Try again");
    await answer({ saved: true });
    expect([saves, status(el)]).toEqual([2, "saved"]);
  });

  it("stays on Saving while a newer change is still waiting to be sent", async () => {
    const el = await open();
    await pick(el, "Hire");
    await tick(1000);
    await pick(el, "No hire");
    await answer({ saved: true });
    expect(status(el)).toBe("saving");
  });

  it("submits the review after a good save, and not after a failed one", async () => {
    const el = await open();
    await press(el, "Submit review");
    await answer({ saved: false });
    expect(fetchMock).not.toHaveBeenCalled();
    expect(toastError).toHaveBeenCalledWith(expect.stringContaining("did not save"));
    await press(el, "Submit review");
    await answer({ saved: true });
    expect(fetchMock).toHaveBeenCalledWith("/api/hiring/reviews/r1/submit", expect.anything());
  });

  it("holds the scores and recommendation still while the review is being sent", async () => {
    const el = await open({ application: rubric("Craft") });
    await press(el, "Submit review");
    expect(choice(el, "3", "Craft").disabled).toBe(true);
    expect(choice(el, "Hire").disabled).toBe(true);
    await answer({ saved: false });
    expect(choice(el, "3", "Craft").disabled).toBe(false);
    expect(choice(el, "Hire").disabled).toBe(false);
  });

  it("never claims to save for someone who has no review to save to", async () => {
    const el = await open({ existingReview: null });
    await pick(el, "Hire");
    await tick(5000);
    expect([saves, status(el)]).toEqual([0, undefined]);
    expect(el.textContent).toContain("Only assigned reviewers can save a review.");
  });
});

describe("scoring", () => {
  it("tells a zero from a score that was never given", async () => {
    const el = await open({ application: rubric("Craft", "Voice") });
    expect(el.textContent).toContain("0 of 2 scored");
    expect(el.querySelectorAll('[aria-label="Craft"] [aria-checked="true"]')).toHaveLength(0);
    await act(async () => choice(el, "0", "Craft").click());
    expect(el.textContent).toContain("1 of 2 scored");
    expect(choice(el, "0", "Craft").getAttribute("aria-checked")).toBe("true");
  });

  it("can't be done by someone who isn't assigned", async () => {
    const el = await open({ application: rubric("Craft"), existingReview: null });
    expect(choice(el, "3", "Craft").disabled).toBe(true);
    expect(el.textContent).not.toContain("Submit review");
  });
});

describe("after submitting", () => {
  const submitted = {
    ...page.existingReview,
    submittedAt: "2026-10-01T20:10:00Z",
    scores: { Craft: 4 },
    overallRecommendation: "Lean Hire",
  };

  it("shows what was sent, read only, and the next review", async () => {
    const el = await open({
      application: rubric("Craft"),
      existingReview: submitted,
      upNext: { left: 4, next: { applicationId: "app-2", domainId: "d-eng", name: "Applicant 2", domainName: null } },
    });
    expect(el.querySelector("[role=radio]")).toBeNull();
    expect(el.textContent).toContain("Submitted Thu, Oct 1, 4:10 PM");
    expect(el.textContent).toContain("Craft4");
    expect(el.textContent).toContain("Lean hire");
    expect(el.textContent).toContain("4 reviews left");
    const next = [...el.querySelectorAll("a")].find((a) => a.textContent === "Next: Applicant 2");
    expect(next?.getAttribute("href")).toBe("/hiring/reviewer/application/app-2?domain=d-eng");
  });

  it("offers the same applicant's other domain by name", async () => {
    const el = await open({
      existingReview: submitted,
      upNext: { left: 1, next: { applicationId: "app-1", domainId: "d-design", name: "Applicant 4", domainName: "Design" } },
    });
    const next = [...el.querySelectorAll("a")].find((a) => a.textContent === "Next: Applicant 4, Design");
    expect(next?.getAttribute("href")).toBe("/hiring/reviewer/application/app-1?domain=d-design");
  });

  it("says when that was the last one", async () => {
    const el = await open({ existingReview: submitted });
    expect(el.textContent).toContain("That was your last review.");
    expect(el.textContent).toContain("Back to My work");
  });
});

describe("a review someone submitted in another tab", () => {
  async function openStale() {
    let review: Record<string, unknown> = { ...page.existingReview, scores: { Craft: 2 } };
    const Stub = createRoutesStub([
      {
        path: "/",
        Component: ReviewerApplicationReview as never,
        loader: () => ({ ...page, application: rubric("Craft"), existingReview: review }),
        action: () => clientAction({ serverAction: async () => ({ saved: false, submitted: true }) } as never) as never,
      },
    ]);
    const { container } = renderDom(createElement(Stub, { initialEntries: ["/"] }));
    await tick();
    review = { ...review, submittedAt: "2026-10-01T20:10:00Z", scores: { Craft: 5 }, overallRecommendation: "Hire" };
    return container;
  }
  const expectSubmittedView = (el: HTMLElement) => {
    expect(el.textContent).toContain("Craft5");
    expect(el.textContent).toContain("Unsubmit");
    expect(toastError.mock.calls).toEqual([[expect.stringContaining("already submitted")]]);
  };

  it("shows what was submitted instead of the older copy, and says why", async () => {
    const el = await openStale();
    await act(async () => choice(el, "1", "Craft").click());
    await tick(1100);
    await tick(10);
    expectSubmittedView(el);
  });

  it("does the same when Submit is pressed on the older copy, and sends nothing", async () => {
    const el = await openStale();
    await press(el, "Submit review");
    await tick(10);
    expectSubmittedView(el);
    expect(fetchMock).not.toHaveBeenCalled();
    expect([...el.querySelectorAll("button")].find((b) => b.textContent === "Unsubmit")?.getAttribute("aria-busy")).not.toBe("true");
  });
});

describe("leaving right after a change", () => {
  const saved: { id: string; recommendation: FormDataEntryValue | null }[] = [];
  async function openTwo(review: Record<string, unknown> = page.existingReview) {
    saved.length = 0;
    const Stub = createRoutesStub([
      {
        path: "/hiring/reviewer/application/:id",
        Component: () => createElement("div", null, createElement(Link, { to: "/hiring/reviewer/application/app-2" }, "Go on"), createElement(ReviewerApplicationReview)),
        loader: ({ params }: { params: { id?: string } }) => ({
          ...page,
          application: { ...page.application, id: params.id },
          existingReview: { ...review, id: `r-${params.id}` },
        }),
        action: async ({ params, request }: { params: { id?: string }; request: Request }) => {
          saved.push({ id: params.id!, recommendation: (await request.formData()).get("overallRecommendation") });
          return { saved: true };
        },
      },
    ] as never);
    const { container } = renderDom(createElement(Stub, { initialEntries: ["/hiring/reviewer/application/app-1"] }));
    await tick();
    return container;
  }
  const goOn = async (el: HTMLElement) => {
    await act(async () => [...el.querySelectorAll("a")].find((a) => a.textContent === "Go on")!.click());
    await tick(50);
    await tick(5000);
  };

  it("saves the change to the review it was made on, once", async () => {
    const el = await openTwo();
    await pick(el, "Hire");
    await goOn(el);
    expect(saved).toEqual([{ id: "app-1", recommendation: "Hire" }]);
    expect(choice(el, "Hire").getAttribute("aria-checked")).toBe("false");
  });

  it("saves to the domain it was made in when the next page is the same applicant's other domain", async () => {
    const sent: unknown[] = [];
    const Stub = createRoutesStub([
      {
        path: "/hiring/reviewer/application/:id",
        Component: () => createElement("div", null, createElement(Link, { to: "/hiring/reviewer/application/app-1?domain=design" }, "Go on"), createElement(ReviewerApplicationReview)),
        loader: ({ request }: { request: Request }) => {
          const domainId = new URL(request.url).searchParams.get("domain")!;
          return {
            ...page,
            domainId,
            application: { ...page.application, domainApplications: [{ id: `da-${domainId}`, domainId, domain: { name: domainId } }] },
            existingReview: { ...page.existingReview, id: `r-${domainId}` },
          };
        },
        action: async ({ request }: { request: Request }) => {
          const form = await request.formData();
          sent.push([form.get("domain"), form.get("overallRecommendation")]);
          return { saved: true };
        },
      },
    ] as never);
    const { container: el } = renderDom(createElement(Stub, { initialEntries: ["/hiring/reviewer/application/app-1?domain=eng"] }));
    await tick();
    expect(el.textContent).toContain("Your review for eng");
    expect(el.textContent).toContain("eng, 26F");
    await pick(el, "Hire");
    await goOn(el);
    expect(sent).toEqual([["eng", "Hire"]]);
    expect(el.textContent).toContain("Your review for design");
    expect(choice(el, "Hire").getAttribute("aria-checked")).toBe("false");
    await pick(el, "No hire");
    await tick(1500);
    expect(sent.at(-1)).toEqual(["design", "No Hire"]);
  });

  it("saves nothing when nothing is waiting", async () => {
    await goOn(await openTwo());
    const submitted = await openTwo({ ...page.existingReview, submittedAt: "2026-10-01T20:10:00Z" });
    await goOn(submitted);
    expect(saved).toEqual([]);
  });
});
