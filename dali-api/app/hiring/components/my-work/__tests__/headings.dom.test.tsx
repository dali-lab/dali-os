// @vitest-environment jsdom
import { act } from "react";
import { createRoutesStub } from "react-router";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { DialogProvider } from "~/components/ui/dialog";
import { ToastProvider } from "~/components/ui/toast";
import { renderDom } from "~/test-utils/render";
import { InterviewSlotPicker } from "../../InterviewSlotPicker";
import { InterviewsView } from "../InterviewsView";
import { ReviewsView } from "../ReviewsView";

vi.mock("~/hiring/components/ApplicantEmailPanel", () => ({ ApplicantEngagementChip: () => null }));

const DAY = 86_400_000;
const applicant = { application: { id: "a1", user: { firstName: "Ada", lastName: "Lovelace" } }, domain: { name: "Design" } };
const interview = (id: string, days: number) => ({
  id,
  role: "InDomain",
  interview: {
    id: `iv-${id}`, status: "Scheduled", domainApplication: applicant, assignments: [],
    startTime: new Date(Date.now() + days * DAY).toISOString(), endTime: new Date(Date.now() + days * DAY + 1_800_000).toISOString(),
  },
});

async function headings(ui: React.ReactNode) {
  const Stub = createRoutesStub([{ path: "/", Component: () => <ToastProvider><DialogProvider>{ui}</DialogProvider></ToastProvider> }]);
  const { container } = renderDom(<Stub />);
  await act(async () => void (await new Promise((r) => setTimeout(r, 20))));
  return [...container.querySelectorAll("h1, h2, h3, h4")].map((h) => `${h.tagName} ${h.textContent!.trim()}`);
}

beforeEach(() => vi.stubGlobal("ResizeObserver", class { observe() {} unobserve() {} disconnect() {} }));
afterEach(() => vi.unstubAllGlobals());

it("puts a review card one heading below the page", async () => {
  const review = { id: "r1", domainApplication: applicant };
  expect(await headings(<ReviewsView reviews={[review]} showCycle={false} emailEngagement={{}} />)).toEqual(["H2 Ada Lovelace"]);
});

it("links one person's two reviews of one application to different domains", async () => {
  const review = (id: string) => ({ id, domainApplication: { ...applicant, applicationId: "a1", domainId: `d-${id}` } });
  const Stub = createRoutesStub([
    { path: "/", Component: () => <ReviewsView reviews={[review("r1"), review("r2")]} showCycle={false} emailEngagement={{}} /> },
  ]);
  const { container } = renderDom(<Stub />);
  await act(async () => void (await new Promise((r) => setTimeout(r, 20))));
  expect([...container.querySelectorAll("a")].map((a) => a.getAttribute("href"))).toEqual([
    "/hiring/reviewer/application/a1?domain=d-r1",
    "/hiring/reviewer/application/a1?domain=d-r2",
  ]);
});

it("puts interview cards under an upcoming and a past heading", async () => {
  vi.stubGlobal("fetch", vi.fn(async () => Response.json([interview("next", 2), interview("last", -2)])));
  expect(await headings(<InterviewsView cycles={[{ id: "c1", name: "Fall" }]} cycleId="c1" needsCalendar={false} unsignedAgreement={false} />)).toEqual([
    "H2 Upcoming interviews", "H3 Ada Lovelace", "H2 Past interviews", "H3 Ada Lovelace",
  ]);
});

it("puts interview days one heading below the domain they are picked for", async () => {
  const groups = [{ date: "Monday, October 5", slots: [] }];
  expect(await headings(<InterviewSlotPicker groups={groups} selectedSlotId={null} onSelect={() => {}} />)).toEqual(["H3 Monday, October 5"]);
});
