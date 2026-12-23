// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const h = vi.hoisted(() => ({
  fetcher: { state: "idle", data: undefined as unknown, submit: () => {} },
  toast: { success: vi.fn(), error: vi.fn() },
}));

vi.mock("~/lib/db.server");
vi.mock("~/lib/auth", () => ({ requireAuth: vi.fn() }));
vi.mock("~/hiring/lib/cycles");
vi.mock("~/lib/s3.server", () => ({ getDownloadUrl: vi.fn() }));
vi.mock("~/hiring/lib/application-reference-labels.server", () => ({ applicationReferenceLabels: vi.fn() }));
vi.mock("~/hiring/lib/application-status.server", () => ({ withdrawApplication: vi.fn() }));
vi.mock("~/components/ui/dialog", () => ({ useDialog: () => ({ confirm: vi.fn() }) }));
vi.mock("~/components/ui/toast", () => ({ useToast: () => h.toast }));
vi.mock("react-router", () => ({
  Link: () => null,
  redirect: vi.fn(),
  useLoaderData: () => ({
    cycleId: "c1",
    submittedAt: "2026-12-02T03:00:00Z",
    withdrawnAt: null,
    canWithdraw: true,
    generalQuestions: [],
    generalAnswers: {},
    domains: [],
    referenceLabels: {},
  }),
  useFetcher: () => h.fetcher,
}));

import PortalApplication, { formatApplicationDay } from "~/routes/portal.application";

let root: Root | null = null;
let host: HTMLDivElement;

async function mount() {
  host = document.createElement("div");
  document.body.appendChild(host);
  const r = createRoot(host);
  root = r;
  await act(async () => r.render(createElement(PortalApplication)));
}

beforeEach(() => {
  h.toast.success.mockReset();
  h.toast.error.mockReset();
  h.fetcher.data = undefined;
});

afterEach(async () => {
  if (!root) return;
  const r = root;
  await act(async () => r.unmount());
  host.remove();
  root = null;
});

describe("portal.application page", () => {
  it("formats dates in Eastern time so server and browser agree", () => {
    expect(formatApplicationDay("2026-12-02T03:00:00Z")).toBe("December 1, 2026");
  });

  it("shows the submitted date in Eastern time, without an em dash", async () => {
    await mount();
    expect(host.textContent).toContain("Submitted December 1, 2026. This shows your most recently saved answers.");
    expect(host.textContent).not.toContain("—");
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
