// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";

vi.setSystemTime(new Date("2026-12-20T16:00:00Z"));

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const toast = { success: vi.fn(), error: vi.fn() };
vi.mock("react-router", () => ({ Link: () => null }));
vi.mock("~/components/ui/dialog", () => ({ useDialog: () => ({ confirm: vi.fn() }) }));
vi.mock("~/components/ui/toast", () => ({ useToast: () => toast }));

const { RejectedView } = await import("~/hiring/components/ApplicationTracker");

let root: Root;
let host: HTMLDivElement;
const fetchMock = vi.fn();

async function mount(feedbackRequest?: { requestedAt: string; answeredAt: string | null } | null) {
  host = document.createElement("div");
  document.body.appendChild(host);
  root = createRoot(host);
  await act(async () => {
    root.render(
      createElement(RejectedView, {
        domainName: "Design",
        cycleName: "Fall 2026",
        domainApplicationId: "da1",
        feedbackRequest,
        viewerTimeZone: "America/New_York",
      }),
    );
  });
}

const button = () => [...host.querySelectorAll("button")].find((b) => b.textContent === "Request feedback");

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

describe("RejectedView feedback request", () => {
  it("posts the request for this role and shows the stored date", async () => {
    fetchMock.mockResolvedValue({ ok: true, json: async () => ({ requestedAt: "2026-12-10T15:00:00.000Z" }) });
    await mount(null);
    await act(async () => button()!.click());

    expect(fetchMock).toHaveBeenCalledWith("/api/hiring/domain-applications/da1/feedback-request", {
      method: "POST",
      credentials: "include",
    });
    expect(host.textContent).toContain("Feedback requested on Dec 10");
    expect(button()).toBeUndefined();
    expect(toast.success).toHaveBeenCalled();
  });

  it("keeps the button and shows the server's reason when the request is refused", async () => {
    fetchMock.mockResolvedValue({ ok: false, json: async () => ({ error: "You've already requested feedback for this role" }) });
    await mount(null);
    await act(async () => button()!.click());

    expect(toast.error).toHaveBeenCalledWith("You've already requested feedback for this role");
    expect(button()).toBeDefined();
  });

  it("shows an earlier request instead of the button", async () => {
    await mount({ requestedAt: "2026-12-01T15:00:00.000Z", answeredAt: null });
    expect(host.textContent).toContain("Feedback requested on Dec 1");
    expect(button()).toBeUndefined();
  });

  it("shows when a lead answered", async () => {
    await mount({ requestedAt: "2026-12-01T15:00:00.000Z", answeredAt: "2026-12-05T15:00:00.000Z" });
    expect(host.textContent).toContain("Answered on Dec 5");
    expect(host.textContent).not.toContain("Feedback requested on");
  });
});
