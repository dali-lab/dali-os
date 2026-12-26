// @vitest-environment jsdom
import { act, useState } from "react";
import { createRoutesStub, Form, Link } from "react-router";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { ToastProvider } from "~/components/ui/toast";
import { DialogProvider } from "~/components/ui/dialog";
import { renderDom, typeInto } from "~/test-utils/render";

vi.mock("~/lib/db.server", () => ({ prisma: {} }));
const Nothing = vi.hoisted(() => () => null);
vi.mock("~/hiring/components/ApplicationViewer", async (orig) => ({ ...(await orig<object>()), ApplicationViewer: Nothing, default: Nothing }));
vi.mock("~/hiring/components/ApplicantEmailPanel", () => ({ ApplicantEmailPanel: Nothing }));
vi.mock("~/hiring/components/PriorApplicationsPanel", () => ({ PriorApplicationsPanel: Nothing }));
vi.mock("~/hiring/components/ApplicationEventsPanel", () => ({ ApplicationEventsPanel: Nothing }));
vi.mock("~/education/components/EducationEngagementPanel", () => ({ EducationEngagementPanel: Nothing }));
vi.mock("~/hiring/components/ApplicationTimeline", () => ({ ApplicationTimeline: Nothing, DecisionCard: Nothing }));
vi.mock("~/hiring/components/InterviewsSection", () => ({ InterviewsSection: Nothing }));
vi.mock("~/hiring/components/ReviewsCard", () => ({ ReviewsCard: Nothing }));
vi.mock("~/components/PresenceBar", () => ({ PresenceBar: Nothing }));
vi.mock("~/hooks/usePresence", () => ({ PresenceBar: Nothing }));
vi.mock("~/hiring/components/lead-cycle/SetupTab", () => ({
  SetupTab: () => {
    const [value, setValue] = useState("");
    return (
      <Form method="post">
        <input aria-label="Setup" value={value} onChange={(e) => setValue(e.target.value)} />
        <button type="submit">Mark ready</button>
      </Form>
    );
  },
}));

import ApplicationPage from "../applications.$domainApplicationId";
import DomainLeadApplicationPage from "../domain-lead.application.$id";
import LeadCyclePage from "../lead.cycle.$id";

const settle = () => act(async () => { await new Promise((r) => setTimeout(r, 20)); });
const button = (c: HTMLElement, label: string) => [...c.querySelectorAll<HTMLElement>("button")].find((b) => b.textContent === label);

async function open(Page: React.ComponentType, data: (id: string) => unknown, action?: () => unknown) {
  const Stub = createRoutesStub([
    { path: "/x/:id", loader: ({ params }) => data(params.id!), action, Component: () => <><Link to="/x/B">next</Link><Page /></> },
  ]);
  const { container } = renderDom(
    <ToastProvider>
      <DialogProvider>
        <Stub initialEntries={["/x/A"]} />
      </DialogProvider>
    </ToastProvider>,
  );
  await settle();
  const next = async () => {
    await act(async () => container.querySelector("a")!.click());
    await settle();
  };
  return { container, next };
}

beforeEach(() => {
  vi.stubGlobal("ResizeObserver", class { observe() {} unobserve() {} disconnect() {} });
  vi.stubGlobal("fetch", vi.fn(async () => Response.json(null)));
});

const user = { firstName: "Ada", lastName: "Lovelace" };
const pages: [string, React.ComponentType, (id: string) => unknown][] = [
  [
    "an application",
    ApplicationPage,
    (id) => ({
      domainApplicationId: id, applicantName: `Applicant ${id}`, domainName: "Design", cycleName: "Fall", submittedAt: null, status: { dot: "unset", label: "In review" },
      lateBy: null, reviews: [], selectedReviewId: null, hiringNote: null, canEditHiringNote: true, application: {}, questionLabels: {}, referenceLabels: {},
      educationEngagement: [], hiringEventEngagement: [], priorApplications: [], criterionLabels: {}, interviews: [], interviewRounds: [], timeline: [], canMoveStage: false,
    }),
  ],
  [
    "a domain lead's application page",
    DomainLeadApplicationPage,
    (id) => ({
      domainApplication: { id, domain: { name: "Design" }, reviews: [], answers: {} },
      application: { id: `app-${id}`, user, hiringNote: null, applicationCycle: { name: "Fall" }, answers: {} },
      canEditNote: true, inferredStatus: "Pending", referenceLabels: {}, priorApplications: [], emailEngagement: null, interviews: [], interviewRounds: [], timeline: [], criteria: {}, criteriaByKey: {},
    }),
  ],
];

describe.each(pages)("going from %s straight to the next one", (_name, Page, data) => {
  it("doesn't carry the note being typed to the next applicant", async () => {
    const { container, next } = await open(Page, data);
    await act(async () => button(container, "Add note")!.click());
    typeInto(container.querySelector("textarea")!, "Knows Ada");
    await next();
    expect(container.querySelector("textarea")).toBeNull();
    await act(async () => button(container, "Add note")!.click());
    expect(container.querySelector("textarea")!.value).toBe("");
  });
});

describe("a hiring cycle's page", () => {
  const cycle = (id: string) => ({
    cycle: { id, name: `Cycle ${id}`, statusUpdates: [], domains: [], hasChallenges: false, closeDate: null, applicants: "Students" },
    memberSetup: null, progress: null, pendingDecisions: [], confidentialityRequired: null, hiringEmails: {}, startTermCandidates: [], phaseStatusByDomain: {}, addedAfterCycle: [],
  });

  it("starts the next cycle from its own data", async () => {
    const { container, next } = await open(LeadCyclePage, cycle);
    const input = () => container.querySelector<HTMLInputElement>('input[aria-label="Setup"]')!;
    typeInto(input(), "typed on A");
    await next();
    expect(container.textContent).toContain("Cycle B");
    expect(input().value).toBe("");
  });

  it("says why each refused change on the page was refused", async () => {
    const action = vi.fn(() => Response.json({ error: "Add a challenge first." }, { status: 409 }));
    const { container } = await open(LeadCyclePage, cycle, action);
    const shown = () => document.body.textContent!.split("Add a challenge first.").length - 1;
    const submit = async () => {
      await act(async () => button(container, "Mark ready")!.click());
      await settle();
    };
    await submit();
    const once = shown();
    expect(once).toBeGreaterThan(0);
    await submit();
    expect(action).toHaveBeenCalledTimes(2);
    expect(shown()).toBeGreaterThan(once);
  });
});
