// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const h = vi.hoisted(() => ({
  canEdit: false,
  canReopen: true,
  reopened: false,
  withdrawnAt: null as string | null,
  confirm: vi.fn(),
  fetcher: { state: "idle", data: undefined as unknown, submit: () => {} },
  toast: { success: vi.fn(), error: vi.fn() },
}));

vi.mock("~/lib/db.server");
vi.mock("~/lib/auth", () => ({ requireAuth: vi.fn() }));
vi.mock("~/hiring/lib/cycles");
vi.mock("~/lib/s3.server", () => ({ getDownloadUrl: vi.fn() }));
vi.mock("~/hiring/lib/application-reference-labels.server", () => ({ applicationReferenceLabels: vi.fn() }));
vi.mock("~/hiring/lib/application-status.server", () => ({ withdrawApplication: vi.fn() }));
vi.mock("~/components/ui/dialog", () => ({ useDialog: () => ({ confirm: h.confirm }) }));
vi.mock("~/components/ui/toast", () => ({ useToast: () => h.toast }));
vi.mock("react-router", async (importOriginal) => ({
  ...(await importOriginal<typeof import("react-router")>()),
  useLoaderData: () => ({
    cycleId: "c1",
    cycleName: "Winter 2027",
    canEdit: h.canEdit,
    deadline: "2026-12-20T04:59:00Z",
    originalDeadline: null,
    submittedAt: "2026-12-02T03:00:00Z",
    withdrawnAt: h.withdrawnAt,
    reopened: h.reopened,
    canWithdraw: h.withdrawnAt === null && !h.reopened,
    canReopen: h.canReopen,
    generalQuestions: [{ key: "n", type: "short_text", required: false, data: { label: "Pronouns" } }],
    generalAnswers: {},
    domains: [],
    referenceLabels: {},
  }),
  useFetcher: () => h.fetcher,
}));

import { MemoryRouter } from "react-router";
import PortalApplication from "~/routes/portal.application";

let root: Root | null = null;
let host: HTMLDivElement;

async function mount() {
  host = document.createElement("div");
  document.body.appendChild(host);
  const r = createRoot(host);
  root = r;
  await act(async () => r.render(createElement(MemoryRouter, null, createElement(PortalApplication))));
}

beforeEach(() => {
  h.toast.success.mockReset();
  h.toast.error.mockReset();
  h.fetcher.data = undefined;
  h.canEdit = false;
  h.canReopen = true;
  h.reopened = false;
  h.withdrawnAt = null;
  h.confirm.mockReset();
});

afterEach(async () => {
  if (!root) return;
  const r = root;
  await act(async () => r.unmount());
  host.remove();
  root = null;
});

vi.setSystemTime(new Date("2026-12-10T12:00:00Z"));

describe("portal.application page", () => {
  it("shows when it was sent in Eastern time, and says so when a question has no answer", async () => {
    await mount();
    expect(host.textContent).toContain("Submitted Tue, Dec 1, 10:00 PM ET.");
    expect(host.textContent).toContain("PronounsNo answer");
    expect(host.textContent).not.toContain("—");
  });

  it("says a reopened application isn't in review, and links back to the form", async () => {
    h.reopened = true;
    await mount();
    expect(host.textContent).not.toContain("Submitted Tue");
    expect(host.textContent).not.toContain("Withdraw application");
    expect(host.textContent).toContain("isn't in review until you submit it again");
    const link = [...host.querySelectorAll("a")].find((a) => a.textContent === "Continue application");
    expect(link?.getAttribute("href")).toBe("/portal/apply/c1");
  });

  it("sits beside the status tab, and links to the form only while it can be changed", async () => {
    await mount();
    const links = () => [...host.querySelectorAll("a")].map((a) => [a.textContent, a.getAttribute("href")]);
    expect(links()).toEqual([
      ["Status", "/portal/hiring?cycle=c1"],
      ["Answers", "/portal/application?cycle=c1"],
    ]);
    h.canEdit = true;
    await act(async () => root!.unmount());
    host.remove();
    await mount();
    expect(links()).toContainEqual(["Edit application", "/portal/apply/c1"]);
    expect(host.textContent).toContain("You can change it until Sat, Dec 19, 11:59 PM ET.");
  });

  const clickWithdraw = async () =>
    act(async () => [...host.querySelectorAll("button")].find((b) => /Withdraw/.test(b.textContent ?? ""))!.click());

  it("says a withdrawal can be undone while applications are open", async () => {
    await mount();
    expect(host.textContent).toContain("Until applications close, you can reopen it and submit it again.");
    expect(host.textContent).not.toContain("contact the DALI team");
    await clickWithdraw();
    expect(h.confirm.mock.calls[0][0].description).toContain("you can reopen it and submit it again");
  });

  it("sends the applicant to the team once applications have closed", async () => {
    h.canReopen = false;
    await mount();
    expect(host.textContent).toContain("To undo it, you'd need to contact the DALI team.");
    expect(host.textContent).not.toContain("reopen");
    await clickWithdraw();
    expect(h.confirm.mock.calls[0][0].description).toContain("contact the DALI team");
  });

  it("links a withdrawn application to reopening it only while that works", async () => {
    h.withdrawnAt = "2026-12-05T03:00:00Z";
    await mount();
    const link = () => [...host.querySelectorAll("a")].find((a) => a.textContent === "Reopen application");
    expect(link()?.getAttribute("href")).toBe("/portal/apply/c1");
    expect(host.textContent).not.toContain("contact the DALI team");
    await act(async () => root!.unmount());
    host.remove();
    h.canReopen = false;
    await mount();
    expect(link()).toBeUndefined();
    expect(host.textContent).toContain("If you change your mind, contact the DALI team.");
  });

  it("confirms a withdrawal with a toast", async () => {
    h.fetcher.data = { ok: true };
    await mount();
    expect(h.toast.success).toHaveBeenCalledWith("Application withdrawn.");
  });

  it("shows the server's reason when a withdrawal fails", async () => {
    h.fetcher.data = { error: "This application is already withdrawn." };
    await mount();
    expect(h.toast.error).toHaveBeenCalledWith("This application is already withdrawn.");
  });
});
