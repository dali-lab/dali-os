// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, createElement, type ReactNode } from "react";
import { createRoutesStub } from "react-router";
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
};

let answerSave: (outcome: { saved: boolean } | Error) => void;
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
  act(async () => el.querySelector<HTMLInputElement>(`input[value="${value}"]`)!.click());
const press = (el: HTMLElement, label: string) =>
  act(async () => [...el.querySelectorAll("button")].find((b) => b.textContent === label)!.click());
const answer = async (outcome: { saved: boolean } | Error) => {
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
    expect(el.querySelector<HTMLInputElement>('input[value="Hire"]')!.checked).toBe(true);
    await press(el, "Try again");
    await answer({ saved: true });
    expect([saves, status(el)]).toEqual([2, "saved"]);
  });

  it("stays on Saving while a newer change is still waiting to be sent", async () => {
    const el = await open();
    await pick(el, "Hire");
    await tick(1000);
    await pick(el, "No Hire");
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

  it("never claims to save for someone who has no review to save to", async () => {
    const el = await open({ existingReview: null });
    await pick(el, "Hire");
    await tick(5000);
    expect([saves, status(el)]).toEqual([0, undefined]);
    expect(el.textContent).toContain("Only assigned reviewers can save a review.");
  });
});
