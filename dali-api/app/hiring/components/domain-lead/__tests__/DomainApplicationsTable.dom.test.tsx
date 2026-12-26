// @vitest-environment jsdom
import { act } from "react";
import { createMemoryRouter, RouterProvider } from "react-router";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { DialogProvider } from "~/components/ui/dialog";
import { ToastProvider } from "~/components/ui/toast";
import { renderDom, typeInto } from "~/test-utils/render";

vi.mock("~/hiring/components/ApplicantEmailPanel", () => ({ ApplicantEngagementChip: () => null }));

import { DomainApplicationsTable } from "../DomainApplicationsTable";
import { DelibsSection } from "../DelibsSection";

type Props = Parameters<typeof DomainApplicationsTable>[0];
const settle = (ms = 20) => act(async () => { await new Promise((r) => setTimeout(r, ms)); });

const decision = (id: string, type: string, createdAt: string) => ({ id, type, stage: "Draft", interviewRoundId: null, createdAt: new Date(createdAt) });
const app = (id: string, firstName: string, decisions: unknown[] = []) => ({
  id,
  user: { id: `u-${id}`, firstName, lastName: "X", daliEmail: null },
  statusUpdates: [{ newStatus: "Submitted", createdAt: new Date() }],
  domainApplications: [{ id: `da-${id}`, submittedAt: new Date(), closureReason: null, decisions, reviews: [], interviews: [] }],
});

async function open(ui: React.ReactElement) {
  const loads = vi.fn(() => null);
  const router = createMemoryRouter([{ path: "/", loader: loads, element: ui }]);
  const { container } = renderDom(
    <ToastProvider>
      <DialogProvider>
        <RouterProvider router={router} />
      </DialogProvider>
    </ToastProvider>,
  );
  await settle();
  return { container, router };
}
const table = (apps: unknown[]) => (
  <DomainApplicationsTable
    apps={apps as Props["apps"]} draftDecisions={[]} cycleReviewersForDomain={[]} cycleId="c1" domainId="d1"
    currentStatus="UnderReview" canAssignReviewers rubricCriteria={[]} emailEngagement={{}}
  />
);

beforeEach(() => {
  vi.stubGlobal("ResizeObserver", class { observe() {} unobserve() {} disconnect() {} });
  vi.stubGlobal("fetch", vi.fn());
});

describe("the domain lead's applications table", () => {
  it("shows each letter at once and writes the search to the address after a pause", async () => {
    const { container, router } = await open(table([app("1", "Ada"), app("2", "Bea")]));
    const search = container.querySelector<HTMLInputElement>("input")!;
    typeInto(search, "Ada ");
    expect(search.value).toBe("Ada ");
    expect(router.state.location.search).toBe("");
    await settle(400);
    expect(search.value).toBe("Ada ");
    expect(container.textContent).not.toContain("Bea X");
    expect(router.state.location.search).toContain("q=Ada");
  });

  it("finalizes the newest of two open drafts", async () => {
    vi.mocked(fetch).mockResolvedValue(Response.json({ id: "f" }));
    const { container } = await open(
      table([app("1", "Ada", [decision("old", "Rejected", "2026-01-01"), decision("new", "Accepted", "2026-01-05")])]),
    );
    await act(async () => [...container.querySelectorAll<HTMLElement>("button")].find((b) => b.textContent === "Finalize")!.click());
    await settle();
    const ok = document.querySelector("[role=alertdialog], [role=dialog]")?.querySelectorAll<HTMLElement>("button");
    if (ok) await act(async () => ok[ok.length - 1].click());
    await settle();
    expect(vi.mocked(fetch).mock.calls.map((c) => c[0])).toEqual(["/api/hiring/decisions/new/finalize"]);
  });
});

describe("starting delibs", () => {
  const section = (
    <DelibsSection
      cycleId="c1" domainId="d1" sessions={[]}
      rounds={[{ id: "first", label: "First delib", count: 2, isFinal: false, leadsToInterviews: true }] as unknown as Parameters<typeof DelibsSection>[0]["rounds"]}
    />
  );

  it.each([
    ["refused", () => Promise.resolve(Response.json({ error: "Sign the agreement first." }, { status: 403 })), "Sign the agreement first."],
    ["unreachable", () => Promise.reject(new TypeError("Failed to fetch")), "Couldn't reach the server."],
  ])("says why when it is %s, and can be tried again", async (_name, answer, message) => {
    vi.mocked(fetch).mockImplementation(answer);
    const { container } = await open(section);
    const start = () => [...container.querySelectorAll<HTMLButtonElement>("button")].find((b) => b.textContent?.startsWith("Start"))!;
    await act(async () => start().click());
    await settle();
    expect(document.body.textContent).toContain(message);
    expect(start().disabled).toBe(false);
  });
});
