// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from "vitest";
import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { renderToStaticMarkup } from "react-dom/server";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const h = vi.hoisted(() => ({
  menu: [] as { label: string; onSelect: () => void }[],
  data: {} as Record<string, unknown>,
  confirm: vi.fn(),
  submit: vi.fn(),
}));

vi.mock("~/lib/db.server");
vi.mock("~/lib/auth", () => ({ requireAuth: vi.fn() }));
vi.mock("~/hiring/lib/cycles", () => ({ getActiveCycles: vi.fn() }));
vi.mock("~/hiring/lib/extension-notice", () => ({ sendExtensionNoticeIfDue: vi.fn() }));
vi.mock("~/hiring/lib/application-tracker.server", () => ({ loadApplicationTracker: vi.fn() }));
vi.mock("~/components/Confetti", () => ({ Confetti: () => null }));
vi.mock("~/components/ui/dialog", () => ({ useDialog: () => ({ confirm: h.confirm }) }));
vi.mock("~/components/ui/toast", () => ({ useToast: () => ({ success: vi.fn(), error: vi.fn() }) }));
vi.mock("~/hiring/lib/domain-withdraw.server", () => ({ withdrawDomainApplication: vi.fn() }));
vi.mock("~/components/shell/page-bar-slot", async (importOriginal) => ({
  ...(await importOriginal<typeof import("~/components/shell/page-bar-slot")>()),
  PageBarMenuItems: ({ items }: { items: { label: string; onSelect: () => void }[] }) => {
    h.menu = items;
    return null;
  },
}));
vi.mock("react-router", async (importOriginal) => ({
  ...(await importOriginal<typeof import("react-router")>()),
  useLoaderData: () => h.data,
  useRevalidator: () => ({ revalidate: vi.fn() }),
  useSearchParams: () => [new URLSearchParams(), vi.fn()],
  useFetcher: () => ({ state: "idle", data: undefined, formData: undefined, submit: h.submit }),
}));

import { MemoryRouter } from "react-router";
import { prisma } from "~/lib/db.server";
import { requireAuth } from "~/lib/auth";
import { getActiveCycles } from "~/hiring/lib/cycles";
import { sendExtensionNoticeIfDue } from "~/hiring/lib/extension-notice";
import { loadApplicationTracker } from "~/hiring/lib/application-tracker.server";
import { withdrawDomainApplication } from "~/hiring/lib/domain-withdraw.server";
import Portal, { action, loader } from "~/routes/portal.hiring";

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
  submittedAt: "2026-11-20T21:10:00Z",
  hasOpenSelectedDomain: false,
  addableDomainNames: [],
  viewerTimeZone: "America/New_York",
};

function render(over: Record<string, unknown> = {}) {
  h.data = { ...base, ...over };
  const html = renderToStaticMarkup(createElement(MemoryRouter, null, createElement(Portal)));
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
  it("links the answers tab to the selected cycle", () => {
    const doc = render({ domainApplications: [da("Developer", "Pending"), da("Design", "Pending")] });
    expect(hrefs(doc)).toContain("/portal/application?cycle=c1");
    expect(hrefs(doc)).not.toContain("/portal/application");
  });

  it("links a withdrawn application's submission to the selected cycle", () => {
    const doc = render({ applicationStatus: "Withdrawn" });
    expect(hrefs(doc)).toContain("/portal/application?cycle=c1");
  });

  it("offers to reopen a withdrawn application while the cycle is open", () => {
    const doc = render({ applicationStatus: "Withdrawn", cycleStatus: "Open" });
    const reopen = [...doc.querySelectorAll("a")].find((l) => l.textContent === "Reopen application");
    expect(reopen?.getAttribute("href")).toBe("/portal/apply/c1");
  });

  it("hides reopen once the cycle has closed", () => {
    const doc = render({ applicationStatus: "Withdrawn", cycleStatus: "UnderReview" });
    expect(doc.body.textContent).not.toContain("Reopen application");
  });

  it("shows when it was sent and until when it can change, in Eastern time", () => {
    const doc = render({
      cycleStatus: "Open",
      hasOpenSelectedDomain: true,
      deadline: "2027-01-25T04:59:00Z",
      domainApplications: [da("Developer", "Pending")],
    });
    expect(doc.querySelector("h1")?.textContent).toBe("Winter 2027");
    expect(doc.querySelector("header")?.textContent).toMatch(/Submitted Fri, Nov 20(, 2026)?, 4:10 PM ET\. ?You can change it until Sun, Jan 24(, 2027)?, 11:59 PM ET\./);
  });

  it("has no answers tab before anything is sent, and shows each unfinished domain", () => {
    const doc = render({
      applicationStatus: "Draft",
      submittedAt: null,
      cycleStatus: "Open",
      domainApplications: [{ ...da("Developer", "ApplicationOpen"), open: true }],
    });
    expect(hrefs(doc)).toEqual(["/portal/apply/c1"]);
    expect(doc.body.textContent).toContain("Finish and submit");
  });

  it("picks the cycle from a select, showing the open one", () => {
    const doc = render({ cycleChoices: [{ id: "c1", name: "Winter 2027" }, { id: "c0", name: "Fall 2026" }] });
    const trigger = doc.querySelector('button[aria-label="Cycle"]')!;
    expect(trigger.getAttribute("aria-haspopup")).toBe("listbox");
    expect(trigger.textContent).toContain("Winter 2027");
  });

  it("offers no cycle select when there is only one", () => {
    const doc = render({ cycleChoices: [{ id: "c1", name: "Winter 2027" }] });
    expect(doc.querySelector('button[aria-label="Cycle"]')).toBeNull();
  });

  it("points to courses and past applications when no cycle is open", () => {
    const doc = render({ cycleId: null, cycleName: null });
    expect(doc.body.textContent).toContain("No application cycle is open");
    expect(doc.body.textContent).not.toMatch(/check back later/i);
    expect(hrefs(doc)).toEqual(["/portal/education?tab=browse", "/portal/applications"]);
  });

  it("points elsewhere when the cycle's applications are closed", () => {
    const doc = render({ hasApplication: false, applicationStatus: null, submittedAt: null, allDomainsClosed: true });
    expect(doc.body.textContent).toContain("Applications are closed");
    expect(hrefs(doc)).toEqual(["/portal/education?tab=browse", "/portal/applications"]);
  });

  it("offers an open domain to add once all of the applicant's own have closed", () => {
    const doc = render({ cycleStatus: "Open", addableDomainNames: ["Design"], domainApplications: [da("Developer", "Pending")] });
    expect(doc.body.textContent).toContain("Design is still open. You can add it to your application.");
    expect([...doc.querySelectorAll("a")].find((a) => a.textContent === "Add Design")?.getAttribute("href")).toBe("/portal/apply/c1");
  });
});

describe("portal.hiring per-domain withdraw", () => {
  async function clickWithdraw(domainApplications: unknown[], label: string) {
    h.data = { ...base, domainApplications };
    const host = document.createElement("div");
    document.body.appendChild(host);
    const root = createRoot(host);
    await act(async () => root.render(createElement(MemoryRouter, null, createElement(Portal))));
    await act(async () => h.menu.find((row) => row.label === label)!.onSelect());
    await act(async () => root.unmount());
    host.remove();
  }

  beforeEach(() => {
    h.confirm.mockReset().mockResolvedValue(true);
    h.submit.mockReset();
  });

  it("confirms and posts a withdraw for one domain while others stay in review", async () => {
    await clickWithdraw([da("Developer", "Pending"), da("Design", "Pending")], "Withdraw from Developer");

    expect(h.confirm).toHaveBeenCalledWith(expect.objectContaining({ title: "Withdraw from Developer?", tone: "destructive" }));
    expect(h.submit).toHaveBeenCalledWith(
      { intent: "withdraw-domain", domainApplicationId: "Developer", domainName: "Developer" },
      { method: "post" },
    );
  });

  it("warns that withdrawing the last domain withdraws the whole application", async () => {
    await clickWithdraw([da("Developer", "Pending"), da("Design", "Withdrawn")], "Withdraw from Developer");

    expect(h.confirm).toHaveBeenCalledWith(expect.objectContaining({ title: "Withdraw your application?" }));
  });

  it("does nothing when the applicant backs out", async () => {
    h.confirm.mockResolvedValue(false);
    await clickWithdraw([da("Developer", "Pending")], "Withdraw from Developer");

    expect(h.submit).not.toHaveBeenCalled();
  });

  it("offers no withdraw once a decision is out", () => {
    render({ domainApplications: [da("Developer", "Rejected"), da("Design", "Pending")] });
    expect(h.menu.map((row) => row.label)).toEqual(["Withdraw from Design"]);
    render({ cycleStatus: "Completed", domainApplications: [da("Design", "Pending")] });
    expect(h.menu).toEqual([]);
  });
});

describe("portal.hiring action", () => {
  const post = (fields: Record<string, string>) => {
    const form = new FormData();
    for (const [k, v] of Object.entries(fields)) form.set(k, v);
    return action({ request: new Request("http://localhost/portal/hiring", { method: "POST", body: form }) } as never) as Promise<Response>;
  };

  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(requireAuth).mockResolvedValue({ ok: true, user: { sub: "u1" } } as never);
  });

  it("withdraws the posted domain as the signed-in applicant", async () => {
    vi.mocked(withdrawDomainApplication).mockResolvedValue({ ok: true, scope: "domain" });
    const res = await post({ intent: "withdraw-domain", domainApplicationId: "da1", domainName: "Design" });

    expect(withdrawDomainApplication).toHaveBeenCalledWith(expect.objectContaining({ domainApplicationId: "da1", userId: "u1" }));
    expect(await res.json()).toEqual({ ok: true, scope: "domain", domainName: "Design" });
  });

  it("passes refusals through with their status", async () => {
    vi.mocked(withdrawDomainApplication).mockResolvedValue({ ok: false, status: 409, error: "A decision has already been shared for this domain." });
    const res = await post({ intent: "withdraw-domain", domainApplicationId: "da1" });

    expect(res.status).toBe(409);
    expect(await res.json()).toEqual({ error: "A decision has already been shared for this domain." });
  });

  it("rejects unknown intents", async () => {
    expect((await post({ intent: "nope" })).status).toBe(400);
    expect(withdrawDomainApplication).not.toHaveBeenCalled();
  });
});
