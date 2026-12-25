// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { anonymous, futureSlots, link, member } from "./fixtures";
import { buttons, click, flush, mount, typeInto, unmount } from "./dom-utils";

const api = vi.hoisted(() => ({ fetchSlots: vi.fn(), holdSlot: vi.fn(), verifyCode: vi.fn(), resendCode: vi.fn() }));

vi.mock("~/booking/lib/guest-api", () => api);
vi.mock("~/components/ui/floating", () => ({
  Select: ({ ariaLabel, onChange }: { ariaLabel: string; onChange: (v: string) => void }) => (
    <button type="button" aria-label={ariaLabel} onClick={() => onChange("America/New_York")}>
      New York
    </button>
  ),
}));
vi.mock("~/booking/lib/guest-time", async (orig) => ({
  ...(await orig<typeof import("~/booking/lib/guest-time")>()),
  detectTimezone: (fallback: string) => fallback,
}));

import { BookingFlow } from "../BookingFlow";
import { shiftMonth, monthOf, monthTitle } from "~/booking/lib/guest-time";

const slots = { durationMin: 30, hostTimezone: "UTC", reason: null, slots: futureSlots() };
const firstDay = slots.slots[0].start.slice(0, 10);

async function open(props: Partial<React.ComponentProps<typeof BookingFlow>> = {}) {
  const el = mount(<BookingFlow link={link} viewer={anonymous} handle="ada" signInHref="/login" {...props} />);
  await flush();
  return el;
}

beforeEach(() => void api.fetchSlots.mockImplementation(async () => slots));
afterEach(() => {
  unmount();
  vi.clearAllMocks();
});

describe("the calendar", () => {
  it("moves a month at a time and won't go before this one", async () => {
    const el = await open();
    const title = () => el.querySelector("[role=grid]")!.getAttribute("aria-label");
    const start = monthOf(firstDay);
    expect(title()).toBe(monthTitle(start));
    click(el.querySelector('[aria-label="Next month"]')!);
    expect(title()).toBe(monthTitle(shiftMonth(start, 1)));
    click(el.querySelector('[aria-label="Previous month"]')!);
    expect(title()).toBe(monthTitle(start));
    if (firstDay.slice(0, 7) === new Date().toISOString().slice(0, 7))
      expect(el.querySelector<HTMLButtonElement>('[aria-label="Previous month"]')!.disabled).toBe(true);
  });

  it("opens only the days with times, and marks the picked one", async () => {
    const el = await open();
    const days = [...el.querySelectorAll<HTMLButtonElement>("[role=gridcell] button")];
    const openDays = days.filter((d) => !d.disabled);
    expect(openDays).toHaveLength(1);
    expect(openDays[0].getAttribute("aria-pressed")).toBe("true");
    expect(openDays[0].getAttribute("aria-label")).toContain("times available");
    expect(openDays[0].className).toContain("guest-day--picked");
  });

  it("has a day strip for phones that swaps with the month and back", async () => {
    const el = await open();
    expect(el.querySelector('[aria-label="Days with open times"]')!.querySelectorAll("button")).toHaveLength(1);
    click(buttons(el, "Month")[0]);
    expect(buttons(el, "Month")).toHaveLength(0);
    click(buttons(el, "Days")[0]);
    expect(buttons(el, "Month")).toHaveLength(1);
  });
});

describe("the time zone", () => {
  it("shows the zone with the time now, and lists times in the one picked", async () => {
    const el = await open();
    expect(el.textContent).toMatch(/\d{1,2}:\d{2} [AP]M now/);
    click(buttons(el, "Change")[0]);
    expect(buttons(el, "Done")).toHaveLength(1);
    click(el.querySelector('[aria-label="Time zone"]')!);
    await flush();
    expect(buttons(el, "Done")).toHaveLength(0);
    const row = el.querySelector('[data-testid="slot-list"] button')!.textContent!;
    expect(row).toMatch(/^[56]:00 AM10:00 AM for Ada/);
  });
});

describe("the picked time", () => {
  it("has a 2px edge, Next beside it, and a bar with Next pinned for phones", async () => {
    const el = await open();
    click(buttons(el, /10:00 AM/)[0]);
    const picked = el.querySelector('[data-testid="slot-list"] [aria-pressed="true"]')!;
    expect(picked.className).toContain("guest-slot--picked");
    const next = buttons(el, "Next");
    expect(next).toHaveLength(2);
    expect(next[0].closest("li")).not.toBeNull();
    const bar = next[1].parentElement!;
    expect(bar.className).toMatch(/fixed.*bottom-0/);
    expect(bar.className).toContain("md:hidden");
    expect(bar.textContent).toContain("15 min");
  });
});

describe("loading and failing", () => {
  it("shows placeholder rows until the times arrive", async () => {
    let release!: (v: typeof slots) => void;
    api.fetchSlots.mockImplementation(() => new Promise((r) => (release = r)));
    const el = await open();
    expect(el.querySelector('[aria-label="Loading open times"]')).not.toBeNull();
    release(slots);
  });

  it("says when the times could not be loaded", async () => {
    api.fetchSlots.mockResolvedValue({ ok: false, error: "invalid" });
    const el = await open();
    expect(el.querySelector("[role=alert]")!.textContent).toBe(
      "Open times could not be loaded. Reloading the page usually fixes this.",
    );
  });
});

describe("the booked page", () => {
  it("offers the calendar, moving and cancelling, and repeats the note", async () => {
    const booking = {
      bookingId: "b1", status: "Confirmed", start: slots.slots[0].start, end: slots.slots[0].end, durationMin: 30,
      guestName: "Katherine Johnson", timezone: "UTC", link, meetingUrl: "https://meet.example.test/abc", location: null,
      cancelledBy: null, canReschedule: true,
    };
    api.holdSlot.mockResolvedValue({ ok: true, bookingId: "b1", needsCode: false, booking, manageToken: "tok" });
    const el = await open({ viewer: member });
    click(buttons(el, /10:00 AM/)[0]);
    click(buttons(el, "Next")[0]);
    typeInto(el.querySelector("textarea")!, "A guide for the museum");
    click(el.querySelector('button[type="submit"]')!);
    await flush();
    expect(el.textContent).toContain("You're booked with Ada");
    expect(buttons(el, "Add to calendar")[0].getAttribute("href")).toContain("calendar.google.com");
    expect(buttons(el, "Reschedule")[0].getAttribute("href")).toBe("/book/manage/tok");
    expect(buttons(el, "Cancel booking")[0].getAttribute("href")).toBe("/book/manage/tok");
    expect(el.textContent).toContain('Your note for Ada: "A guide for the museum"');
  });
});

describe("the tiles", () => {
  it("fill the panel, its corner on phones, and the page's corner above its content on wide screens", async () => {
    const el = await open();
    const tiles = [...el.querySelectorAll("[data-art-tiles]")];
    expect(tiles).toHaveLength(3);
    const page = tiles.find((t) => !t.closest("aside"))!;
    expect(page.className).toContain("md:block");
    expect(page.className).toContain("z-[2]");
    expect(el.querySelector("main")!.className).toContain("z-[1]");
  });
});
