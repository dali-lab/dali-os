// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";

vi.setSystemTime(new Date("2026-12-20T16:00:00Z"));

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const toast = { success: vi.fn(), error: vi.fn() };
vi.mock("~/components/ui/toast", () => ({ useToast: () => toast }));
vi.mock("~/hooks/useUserTimeZone", () => ({ useUserTimeZone: () => "America/New_York" }));

const { FeedbackRequestsPanel } = await import("~/hiring/components/FeedbackRequestsPanel");

const row = {
  id: "fr1",
  domainApplicationId: "da1",
  applicantName: "Ada Lovelace",
  applicantEmail: "ada@dartmouth.edu",
  domainId: "dev",
  domainName: "Fullstack Development",
  requestedAt: "2026-12-10T15:00:00.000Z",
  answeredAt: null,
  answeredByName: null,
};

let root: Root;
let host: HTMLDivElement;
const fetchMock = vi.fn();

async function mount(domainId?: string) {
  host = document.createElement("div");
  document.body.appendChild(host);
  root = createRoot(host);
  await act(async () => {
    root.render(createElement(FeedbackRequestsPanel, { cycleId: "c1", domainId }));
  });
}

const json = (body: unknown, ok = true) => Promise.resolve({ ok, status: ok ? 200 : 403, json: async () => body });
const markButton = () => [...host.querySelectorAll("button")].find((b) => b.textContent === "Mark answered");

beforeEach(() => {
  fetchMock.mockReset();
  toast.success.mockReset();
  toast.error.mockReset();
  vi.stubGlobal("fetch", fetchMock);
});

afterEach(async () => {
  await act(async () => root.unmount());
  host.remove();
  vi.unstubAllGlobals();
});

describe("FeedbackRequestsPanel", () => {
  it("shows a loading state until the list arrives", async () => {
    fetchMock.mockReturnValue(new Promise(() => {}));
    await mount();
    expect(host.querySelector("[role=status]")?.textContent).toBe("Loading feedback requests");
  });

  it("shows the empty state", async () => {
    fetchMock.mockReturnValue(json({ requests: [] }));
    await mount("dev");
    expect(fetchMock.mock.calls[0][0]).toBe("/api/hiring/cycles/c1/feedback-requests?domainId=dev");
    expect(host.textContent).toContain("No feedback requests");
  });

  it("says when the list couldn't load", async () => {
    fetchMock.mockReturnValue(json({}, false));
    await mount();
    expect(host.textContent).toContain("Couldn't load feedback requests");
  });

  it("lists requests with the role on the cycle page and marks one answered", async () => {
    fetchMock.mockReturnValueOnce(json({ requests: [row] }));
    await mount();
    expect(fetchMock.mock.calls[0][0]).toBe("/api/hiring/cycles/c1/feedback-requests");
    expect(host.textContent).toContain("Ada Lovelace · Fullstack Development");
    expect(host.textContent).toContain("ada@dartmouth.edu");
    expect(host.textContent).toContain("Requested Dec 10");
    expect(host.textContent).toContain("1 open");

    fetchMock.mockReturnValueOnce(json({ answeredAt: "2026-12-12T15:00:00.000Z", answeredByName: "Grace Hopper" }));
    await act(async () => markButton()!.click());

    expect(fetchMock.mock.calls[1]).toEqual(["/api/hiring/feedback-requests/fr1/answer", { method: "POST", credentials: "include" }]);
    expect(host.textContent).toContain("Answered Dec 12 by Grace Hopper");
    expect(markButton()).toBeUndefined();
    expect(host.textContent).not.toContain("1 open");
  });

  it("leaves the role out on a domain page and reports a failed mark", async () => {
    fetchMock.mockReturnValueOnce(json({ requests: [row] }));
    await mount("dev");
    expect(host.textContent).not.toContain("Fullstack Development");

    fetchMock.mockReturnValueOnce(json({ error: "Forbidden" }, false));
    await act(async () => markButton()!.click());
    expect(toast.error).toHaveBeenCalledWith("Forbidden");
    expect(markButton()).toBeDefined();
  });
});
