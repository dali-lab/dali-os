// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { renderToString } from "react-dom/server";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

vi.mock("react-router", () => ({ Link: () => null }));
const confirm = vi.fn();
vi.mock("~/components/ui/dialog", () => ({ useDialog: () => ({ confirm }) }));
vi.mock("~/hiring/components/InterviewSlotPicker", () => ({
  InterviewSlotPicker: ({ groups, onSelect }: { groups: { slots: { id: string }[] }[]; onSelect: (s: { id: string }) => void }) =>
    createElement(
      "div",
      { "data-testid": "picker", onClick: () => onSelect(groups[0].slots[0]) },
      `${groups.reduce((n, g) => n + g.slots.length, 0)} slots`,
    ),
}));

const { InterviewScheduledView } = await import("~/hiring/components/ApplicationTracker");

const hours = (n: number) => new Date(Date.now() + n * 60 * 60_000).toISOString();

let root: Root | undefined;
let host: HTMLDivElement | undefined;

type Times = { startTime: string; rescheduleBy: string; cancelBy: string };

const onRescheduled = vi.fn();
const fetchMock = vi.fn();

const view = (interview: Times) =>
  createElement(InterviewScheduledView, {
    domainApp: {
      id: "da1",
      domainId: "dev",
      domainName: "Developer",
      inferredStatus: "InterviewScheduled",
      interview: { id: "iv1", endTime: interview.startTime, status: "Scheduled", ...interview },
    },
    cycleId: "cycle1",
    cycleName: "Fall 2026",
    viewerTimeZone: "America/New_York",
    onCancelled: () => {},
    onRescheduled,
  });

async function mount(interview: Times) {
  host = document.createElement("div");
  document.body.appendChild(host);
  root = createRoot(host);
  await act(async () => root!.render(view(interview)));
}

const buttons = () => Array.from(host!.querySelectorAll("button")).map((b) => b.textContent);
const buttonNamed = (name: string) =>
  Array.from(host!.querySelectorAll("button")).find((b) => b.textContent === name) as HTMLButtonElement;
const OPEN = () => ({ startTime: hours(48), rescheduleBy: hours(36), cancelBy: hours(48) });
const SLOT = { startTime: "2030-04-15T13:00:00.000Z", endTime: "2030-04-15T13:30:00.000Z" };
const slotsResponse = (slots: unknown[]) => ({ ok: true, status: 200, headers: new Headers(), json: async () => slots });

beforeEach(() => {
  fetchMock.mockReset();
  onRescheduled.mockReset();
  vi.stubGlobal("fetch", fetchMock);
});

afterEach(async () => {
  if (root) await act(async () => root!.unmount());
  host?.remove();
  root = undefined;
  host = undefined;
  vi.unstubAllGlobals();
});

describe("InterviewScheduledView", () => {
  it("offers both actions while the reschedule window is open", async () => {
    await mount({ startTime: hours(48), rescheduleBy: hours(36), cancelBy: hours(48) });
    expect(buttons()).toEqual(["Reschedule", "Cancel and withdraw from Developer"]);
    expect(host!.textContent).not.toContain("Need a different time?");
    expect(host!.querySelector('a[href^="mailto:"]')).toBeNull();
  });

  it("drops Reschedule past the cutoff and points to the team before anyone picks a time", async () => {
    await mount({ startTime: hours(6), rescheduleBy: hours(-6), cancelBy: hours(6) });
    expect(buttons()).toEqual(["Cancel and withdraw from Developer"]);
    expect(host!.textContent).toContain("Need a different time?");
    expect(host!.querySelector('a[href^="mailto:"]')).not.toBeNull();
  });

  it("offers no actions once the interview has started", async () => {
    await mount({ startTime: hours(-1), rescheduleBy: hours(-13), cancelBy: hours(-1) });
    expect(buttons()).toEqual([]);
    expect(host!.textContent).toContain("Your interview time has passed");
  });

  it("renders no deadline-dependent actions on the server, so hydration matches", () => {
    const html = renderToString(view({ startTime: hours(6), rescheduleBy: hours(-6), cancelBy: hours(6) }));
    expect(html).not.toContain("Reschedule");
    expect(html).not.toContain("Cancel and withdraw");
    expect(html).not.toContain("Need a different time?");
  });

  it("shows a failed slot load as an error with retry, not as no slots", async () => {
    await mount(OPEN());
    fetchMock.mockResolvedValueOnce({ ok: false, status: 500, headers: new Headers(), json: async () => ({}) });
    await act(async () => buttonNamed("Reschedule").click());

    expect(host!.textContent).toContain("Interview times couldn't be loaded");
    expect(host!.textContent).not.toContain("No other interview times are open");

    fetchMock.mockResolvedValueOnce(slotsResponse([SLOT]));
    await act(async () => buttonNamed("Try again").click());
    expect(host!.querySelector("[data-testid=picker]")?.textContent).toBe("1 slots");
  });

  it("says when there are genuinely no other times", async () => {
    await mount(OPEN());
    fetchMock.mockResolvedValueOnce(slotsResponse([]));
    await act(async () => buttonNamed("Reschedule").click());

    expect(host!.textContent).toContain("No other interview times are open right now");
  });

  it("sends only the new start time, leaving the end and mode to the server", async () => {
    await mount(OPEN());
    fetchMock.mockResolvedValueOnce(slotsResponse([SLOT]));
    await act(async () => buttonNamed("Reschedule").click());
    await act(async () => (host!.querySelector("[data-testid=picker]") as HTMLElement).click());
    fetchMock.mockResolvedValueOnce({ ok: true, status: 201, json: async () => ({}) });
    await act(async () => buttonNamed("Confirm new time").click());

    const [url, init] = fetchMock.mock.calls[1];
    expect(url).toBe("/api/hiring/my-interview/reschedule");
    expect(JSON.parse(init.body)).toEqual({ domainApplicationId: "da1", newStart: SLOT.startTime });
    expect(onRescheduled).toHaveBeenCalled();
  });

  it("still offers the contact line once both the reschedule and cancel windows have closed", async () => {
    await mount({ startTime: hours(1), rescheduleBy: hours(-11), cancelBy: hours(-1) });
    expect(buttons()).toEqual([]);
    expect(host!.textContent).toContain("Need a different time?");
  });

  it("warns plainly that cancelling withdraws from the domain", async () => {
    confirm.mockReset();
    await mount(OPEN());
    await act(async () => buttonNamed("Cancel and withdraw from Developer").click());

    const opts = confirm.mock.calls[0][0];
    expect(opts.title).toBe("Cancel and withdraw from Developer?");
    expect(opts.description).toContain("withdraws you from Developer");
    expect(opts.description).toContain("can't book another interview");
    expect(opts.confirmLabel).toBe("Cancel and withdraw");
  });
});
