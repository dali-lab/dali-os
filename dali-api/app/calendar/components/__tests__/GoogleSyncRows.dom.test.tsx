// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import type { GoogleSyncState } from "~/calendar/lib/google-sync-state.server";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const submit = vi.fn();
const toastError = vi.fn();
let fetcherData: unknown;
vi.mock("~/components/ui/toast", () => ({ useToast: () => ({ error: toastError }) }));
const confirm = vi.fn();
vi.mock("react-router", () => ({
  Link: ({ to, children, className }: { to: string; children: React.ReactNode; className?: string }) =>
    createElement("a", { href: to, className }, children),
  useFetcher: () => ({ state: "idle", submit, data: fetcherData }),
}));
vi.mock("~/components/ui/dialog", () => ({ useDialog: () => ({ confirm }) }));

const { GoogleSyncRows, GoogleUpdatedLine } = await import("~/calendar/components/GoogleSyncRows");

let container: HTMLDivElement;
let root: Root;

const quiet: GoogleSyncState = { updated: null, continuation: null, unreachable: null, maybeDeleted: null };

async function mount(node: React.ReactElement) {
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
  await act(async () => root.render(node));
}

const rows = (state: Partial<GoogleSyncState>) =>
  mount(createElement(GoogleSyncRows, { meetingId: "m1", state: { ...quiet, ...state } }));
const button = (label: string) => Array.from(container.querySelectorAll("button")).find((b) => b.textContent === label) as HTMLButtonElement;

beforeEach(() => {
  vi.clearAllMocks();
  fetcherData = undefined;
});
afterEach(() => {
  act(() => root.unmount());
  container.remove();
});

describe("GoogleUpdatedLine", () => {
  it("renders the muted line with a relative time", async () => {
    const atIso = new Date(Date.now() - 2 * 3_600_000).toISOString();
    await mount(createElement(GoogleUpdatedLine, { updated: { what: "Time", atIso } }));
    expect(container.textContent).toBe("Time updated from Google Calendar 2 hours ago");
  });

  it("renders nothing without an update", async () => {
    await mount(createElement(GoogleUpdatedLine, { updated: null }));
    expect(container.textContent).toBe("");
  });
});

describe("GoogleSyncRows", () => {
  it("says why when Keep or Cancel is refused", async () => {
    fetcherData = { error: "Google Calendar is not answering" };
    await rows({ maybeDeleted: { atIso: new Date().toISOString() } as never });
    expect(toastError).toHaveBeenCalledWith("Google Calendar is not answering");
  });

  it("renders nothing when there is nothing to say", async () => {
    await rows({});
    expect(container.textContent).toBe("");
  });

  it("links a continuation row to the other series", async () => {
    await rows({ continuation: { id: "c1", linkLabel: "Open series", text: "Moved to Tuesdays at 10:30 AM from Jan 12." } });
    expect(container.textContent).toContain("Moved to Tuesdays at 10:30 AM from Jan 12.");
    const link = container.querySelector("a")!;
    expect(link.textContent).toBe("Open series");
    expect(link.getAttribute("href")).toBe("/calendar/meeting/c1");
  });

  it("offers a reconnect link for a revoked account", async () => {
    await rows({ unreachable: { kind: "reconnect", text: "DALI OS can't reach this meeting in Google Calendar, so changes made there aren't showing up." } });
    const link = container.querySelector("a")!;
    expect(link.textContent).toBe("Reconnect Google");
    expect(link.getAttribute("href")).toBe("/oauth/calendar/google/start");
    expect(link.getAttribute("target")).toBe("_top");
  });

  it("shows the other unreachable copy with no action", async () => {
    await rows({ unreachable: { kind: "other", text: "DALI OS can't reach this meeting in Google Calendar. It may have been moved to a calendar your account can't open." } });
    expect(container.textContent).toContain("may have been moved");
    expect(container.querySelector("a")).toBeNull();
    expect(container.querySelector("button")).toBeNull();
  });

  describe("maybe deleted", () => {
    const flagged = () => rows({ maybeDeleted: { text: "This meeting may have been deleted in Google Calendar. DALI OS left it as it is." } });

    it("keeps the meeting without asking", async () => {
      await flagged();
      await act(async () => button("Keep meeting").click());
      expect(confirm).not.toHaveBeenCalled();
      expect(submit).toHaveBeenCalledWith({ intent: "keep-maybe-deleted" }, { method: "post", action: "/calendar/meeting/m1" });
    });

    it("draws both buttons quiet, with danger ink only on Cancel", async () => {
      await flagged();
      expect(button("Keep meeting").className).toContain("dali-btn--secondary");
      expect(button("Keep meeting").className).not.toContain("dali-btn--danger");
      expect(button("Cancel in DALI OS").className).toContain("dali-btn--secondary");
      expect(button("Cancel in DALI OS").className).toContain("dali-btn--danger");
      expect(button("Cancel in DALI OS").className).not.toContain("dali-btn--destructive");
    });

    it("cancels only after the confirm", async () => {
      confirm.mockResolvedValueOnce(true);
      await flagged();
      await act(async () => button("Cancel in DALI OS").click());
      expect(confirm).toHaveBeenCalledWith(expect.objectContaining({ tone: "destructive" }));
      expect(submit).toHaveBeenCalledWith({ intent: "cancel-maybe-deleted" }, { method: "post", action: "/calendar/meeting/m1" });
    });

    it("does nothing when the confirm is declined", async () => {
      confirm.mockResolvedValueOnce(false);
      await flagged();
      await act(async () => button("Cancel in DALI OS").click());
      expect(submit).not.toHaveBeenCalled();
    });
  });
});
