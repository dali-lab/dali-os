// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from "vitest";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";

const h = vi.hoisted(() => ({ data: {} as Record<string, unknown> }));

vi.mock("~/lib/db.server");
vi.mock("~/lib/auth", () => ({ requireAuth: vi.fn() }));
vi.mock("~/hiring/lib/cycles", () => ({ getActiveCycles: vi.fn() }));
vi.mock("~/hiring/lib/extension-notice", () => ({ sendExtensionNoticeIfDue: vi.fn() }));
vi.mock("~/hiring/lib/application-tracker.server", () => ({ loadApplicationTracker: vi.fn() }));
vi.mock("~/components/Confetti", () => ({ Confetti: () => null }));
vi.mock("~/components/ui/dialog", () => ({ useDialog: () => ({ confirm: vi.fn() }) }));
vi.mock("react-router", () => ({
  Link: ({ to, children, ...rest }: { to: string; children: unknown }) =>
    createElement("a", { href: to, ...rest }, children as never),
  useLoaderData: () => h.data,
  useRevalidator: () => ({ revalidate: vi.fn() }),
  useSearchParams: () => [new URLSearchParams(), vi.fn()],
}));

import { prisma } from "~/lib/db.server";
import { requireAuth } from "~/lib/auth";
import { getActiveCycles } from "~/hiring/lib/cycles";
import { sendExtensionNoticeIfDue } from "~/hiring/lib/extension-notice";
import { loadApplicationTracker } from "~/hiring/lib/application-tracker.server";
import Portal, { loader } from "~/routes/portal.hiring";

const base = {
  cycleName: "Winter 2027",
  cycleId: "c1",
  cycleStatus: "UnderReview",
  cycleChoices: [{ id: "c1", name: "Winter 2027" }],
  closeDate: null,
  originalCloseDate: null,
  deadline: null,
  allDomainsClosed: false,
  openDomainsNote: null,
  domainApplications: [],
  slotDurationMinutes: 30,
  hasApplication: true,
  applicationStatus: "Submitted",
  hasOpenSelectedDomain: false,
  addableDomainNames: [],
  viewerTimeZone: "America/New_York",
};

function render(over: Record<string, unknown> = {}) {
  h.data = { ...base, ...over };
  const html = renderToStaticMarkup(createElement(Portal));
  return new DOMParser().parseFromString(html, "text/html");
}

const hrefs = (doc: Document) => [...doc.querySelectorAll("a")].map((a) => a.getAttribute("href"));
const da = (id: string, inferredStatus: string) => ({ id, domainId: id, domainName: id, inferredStatus, interview: null });

describe("portal.hiring loader", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(requireAuth).mockResolvedValue({ ok: true, user: { sub: "u1" } } as never);
    const db = prisma as any;
    db.user = { findUnique: vi.fn().mockResolvedValue({ timeZone: null }) };
    db.application = { findMany: vi.fn().mockResolvedValue([]) };
    db.applicationCycle = {
      findUniqueOrThrow: vi.fn().mockResolvedValue({
        id: "c1",
        name: "Winter 2027",
        closeDate: null,
        originalCloseDate: new Date("2026-11-01T00:00:00Z"),
        statusUpdates: [],
      }),
    };
    vi.mocked(getActiveCycles).mockResolvedValue([{ id: "c1", name: "Winter 2027", currentStatus: "Open" }] as never);
    vi.mocked(loadApplicationTracker).mockResolvedValue({} as never);
  });

  it("leaves the extension notice to the background job", async () => {
    await loader({ request: new Request("http://localhost/portal/hiring") } as never);

    expect(loadApplicationTracker).toHaveBeenCalled();
    expect(sendExtensionNoticeIfDue).not.toHaveBeenCalled();
  });
});

describe("portal.hiring page", () => {
  it("links each submission view to the selected cycle", () => {
    const doc = render({ domainApplications: [da("Developer", "Pending"), da("Design", "Pending")] });
    expect(hrefs(doc)).toContain("/portal/application?cycle=c1");
    expect(hrefs(doc)).not.toContain("/portal/application");
  });

  it("links a withdrawn application's submission to the selected cycle", () => {
    const doc = render({ applicationStatus: "Withdrawn" });
    expect(hrefs(doc)).toContain("/portal/application?cycle=c1");
  });

  it("opens the only domain card", () => {
    const doc = render({ domainApplications: [da("Developer", "Pending")] });
    expect(doc.querySelector("button[aria-expanded]")?.getAttribute("aria-expanded")).toBe("true");
  });

  it("switches cycles with the shared segmented nav", () => {
    const doc = render({ cycleChoices: [{ id: "c1", name: "Winter 2027" }, { id: "c0", name: "Fall 2026" }] });
    const nav = doc.querySelector('nav[aria-label="Cycles"]')!;
    expect([...nav.querySelectorAll("a")].map((a) => [a.getAttribute("href"), a.getAttribute("aria-current")])).toEqual([
      ["?cycle=c1", "page"],
      ["?cycle=c0", null],
    ]);
  });

  it("points to courses and past applications when no cycle is open", () => {
    const doc = render({ cycleId: null, cycleName: null });
    expect(doc.body.textContent).toContain("No application cycle is open");
    expect(doc.body.textContent).not.toMatch(/check back later/i);
    expect(hrefs(doc)).toEqual(["/portal/education?tab=browse", "/portal/applications"]);
  });

  it("points elsewhere when the cycle's applications are closed", () => {
    const doc = render({ hasApplication: false, applicationStatus: null, allDomainsClosed: true });
    expect(doc.body.textContent).toContain("Applications are closed");
    expect(hrefs(doc)).toEqual(["/portal/education?tab=browse", "/portal/applications"]);
  });

  it("shows the edit banner's call to action as a shared button", () => {
    const doc = render({
      cycleStatus: "Open",
      hasOpenSelectedDomain: true,
      domainApplications: [da("Developer", "Pending")],
    });
    const cta = [...doc.querySelectorAll("a")].find((a) => a.textContent === "Edit application")!;
    expect(cta.className).toContain("dali-btn");
  });
});
