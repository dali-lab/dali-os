// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { link, manageView } from "./fixtures";
import { buttons, click, flush, mount, typeInto, unmount } from "./dom-utils";

const api = vi.hoisted(() => ({
  fetchSlots: vi.fn(),
  rescheduleBooking: vi.fn(),
  cancelBooking: vi.fn(),
}));

vi.mock("~/booking/lib/guest-api", () => api);
const confirm = vi.hoisted(() => vi.fn());
vi.mock("~/components/ui/dialog", () => ({ useDialog: () => ({ confirm }) }));
vi.mock("~/components/ui/floating", () => ({ Select: () => null }));
vi.mock("~/booking/lib/guest-time", async (orig) => ({
  ...(await orig<typeof import("~/booking/lib/guest-time")>()),
  detectTimezone: (fallback: string) => fallback,
}));

import { ManageBooking } from "../ManageBooking";

function slotsAround(start: string) {
  const at = new Date(start).getTime();
  return [at - 3_600_000, at, at + 3_600_000].map((t) => ({
    start: new Date(t).toISOString(),
    end: new Date(t + 1_800_000).toISOString(),
    seatsLeft: 1,
    full: false,
  }));
}

beforeEach(() => {
  api.fetchSlots.mockImplementation(async () => ({
    durationMin: 30,
    hostTimezone: "UTC",
    reason: null,
    slots: slotsAround(booking.start),
  }));
});

let booking = manageView();
beforeEach(() => {
  booking = manageView();
  confirm.mockResolvedValue(true);
});

afterEach(() => {
  unmount();
  vi.clearAllMocks();
});

describe("a confirmed booking", () => {
  it("marks the current time and moves to the picked one", async () => {
    api.rescheduleBooking.mockImplementation(async (_t: string, start: string) => ({
      ok: true,
      booking: manageView({ start }),
    }));
    const el = mount(<ManageBooking token="tok" initial={booking} />);
    await flush();
    expect(el.textContent).toContain("Your booking with Ada");
    expect(el.textContent).toContain("Moving or cancelling it updates the calendar invite for you and Ada.");
    const current = buttons(el, /current/)[0] as HTMLButtonElement;
    expect(current.disabled).toBe(true);
    expect(el.textContent).toContain("current");
    const options = [...el.querySelectorAll<HTMLButtonElement>("li button")].filter((b) => !b.disabled);
    expect(options).toHaveLength(2);
    click(options[1]);
    const move = buttons(el, /^Move to /)[0];
    expect(move).toBeTruthy();
    click(move);
    await flush();
    expect(api.rescheduleBooking).toHaveBeenCalledWith("tok", expect.any(String));
    expect(el.querySelector('[role="status"]')!.textContent).toContain("The booking moved.");
    expect(buttons(el, "Cancel booking")).toHaveLength(1);
    click([...el.querySelectorAll<HTMLButtonElement>("li button")].filter((b) => !b.disabled)[0]);
    click(buttons(el, /^Move to /)[0]);
    await flush();
    expect(api.rescheduleBooking).toHaveBeenCalledTimes(2);
  });

  it("names the day the host sees next to the host's time", async () => {
    booking = manageView({ link: { ...link, host: { ...link.host, timezone: "Asia/Tokyo" } } });
    const el = mount(<ManageBooking token="tok" initial={booking} />);
    await flush();
    const slot = slotsAround(booking.start)[2]!.start;
    click([...el.querySelectorAll<HTMLButtonElement>("li button")].filter((b) => !b.disabled)[1]);
    const hostDay = new Intl.DateTimeFormat("en-US", { timeZone: "Asia/Tokyo", month: "short", day: "numeric" }).format(new Date(slot));
    expect(slot.slice(8, 10)).not.toBe(hostDay.split(" ")[1]!.padStart(2, "0"));
    expect(el.textContent).toMatch(new RegExp(`${hostDay}[^.]*for Ada\\.`));
  });

  it("shows a rescheduling error inline and keeps the booking", async () => {
    api.rescheduleBooking.mockResolvedValue({ ok: false, error: "slot_taken" });
    const el = mount(<ManageBooking token="tok" initial={booking} />);
    await flush();
    click([...el.querySelectorAll<HTMLButtonElement>("li button")].filter((b) => !b.disabled)[0]);
    click(buttons(el, /^Move to /)[0]);
    await flush();
    expect(el.querySelector('[role="alert"]')!.textContent).toContain("That time was just taken.");
    expect(el.textContent).toContain("Your booking with Ada");
  });

  it("asks before cancelling, and keeps the booking on no", async () => {
    confirm.mockResolvedValue(false);
    const el = mount(<ManageBooking token="tok" initial={booking} />);
    await flush();
    click(buttons(el, "Cancel booking")[0]);
    await flush();
    expect(confirm).toHaveBeenCalledWith(expect.objectContaining({ title: "Cancel your booking with Ada?", tone: "destructive" }));
    expect(api.cancelBooking).not.toHaveBeenCalled();
  });

  it("cancels with the optional note and then shows a read-only state", async () => {
    api.cancelBooking.mockResolvedValue({ ok: true, booking: manageView({ status: "Cancelled", canReschedule: false }) });
    const el = mount(<ManageBooking token="tok" initial={booking} />);
    await flush();
    typeInto(el.querySelector('input[placeholder^="Note for Ada"]')!, "Plans changed");
    click(buttons(el, "Cancel booking")[0]);
    await flush();
    expect(api.cancelBooking).toHaveBeenCalledWith("tok", "Plans changed");
    expect(el.textContent).toContain("Your booking was cancelled");
    expect(buttons(el, "Cancel booking")).toHaveLength(0);
  });
});

describe("bookings that cannot change", () => {
  it("is read-only once cancelled", async () => {
    const el = mount(<ManageBooking token="tok" initial={manageView({ status: "Cancelled", canReschedule: false })} />);
    await flush();
    expect(el.textContent).toContain("This booking was cancelled");
    expect(buttons(el, "Cancel booking")).toHaveLength(0);
    expect(api.fetchSlots).not.toHaveBeenCalled();
  });

  it("is read-only once the time has passed", async () => {
    const past = new Date(Date.now() - 86_400_000);
    const el = mount(
      <ManageBooking
        token="tok"
        initial={manageView({ start: past.toISOString(), end: new Date(past.getTime() + 1_800_000).toISOString(), canReschedule: false })}
      />,
    );
    await flush();
    expect(el.textContent).toContain("This booking has already happened");
    expect(buttons(el, "Cancel booking")).toHaveLength(0);
  });

  it("offers only cancelling when the link no longer takes new times", async () => {
    const el = mount(<ManageBooking token="tok" initial={manageView({ canReschedule: false, link: { ...link } })} />);
    await flush();
    expect(el.textContent).not.toContain("New time");
    expect(buttons(el, "Cancel booking")).toHaveLength(1);
  });
});
