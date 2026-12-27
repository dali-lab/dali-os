// @vitest-environment jsdom
import { buttonClasses } from "~/components/ui/Button";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { anonymous, futureSlots, link, member, officeHoursLink } from "./fixtures";
import { buttons, click, flush, mount, paste, typeInto, unmount } from "./dom-utils";

const api = vi.hoisted(() => ({
  fetchSlots: vi.fn(),
  holdSlot: vi.fn(),
  verifyCode: vi.fn(),
  resendCode: vi.fn(),
}));

vi.mock("~/booking/lib/guest-api", () => api);
vi.mock("~/components/ui/floating", () => ({ Select: () => null }));
vi.mock("~/booking/lib/guest-time", async (orig) => ({
  ...(await orig<typeof import("~/booking/lib/guest-time")>()),
  detectTimezone: (fallback: string) => fallback,
}));

import { BookingFlow } from "../BookingFlow";

const signIn = "/login?next=%2Fbook%2Fada%2Fgeneral";

function open(props: Partial<React.ComponentProps<typeof BookingFlow>> = {}) {
  return mount(<BookingFlow link={link} viewer={anonymous} handle="ada" signInHref={signIn} {...props} />);
}

beforeEach(() => {
  api.fetchSlots.mockImplementation(async () => ({ durationMin: 30, hostTimezone: "UTC", reason: null, slots: futureSlots() }));
});

afterEach(() => {
  unmount();
  vi.clearAllMocks();
});

describe("picking a time", () => {
  it("lists the day's slots with the host's time", async () => {
    const el = open();
    await flush();
    expect(el.textContent).toContain("Ada's open times");
    expect(el.textContent).toContain("Booking sends a calendar invite to you and Ada.");
    expect(el.textContent).toContain("10:00 AM for Ada");
  });

  it("caps the slot list at the calendar's height on desktop so long days scroll in place", async () => {
    const el = open();
    await flush();
    const list = el.querySelector('[data-testid="slot-list"]')!;
    expect(list.className).toContain("md:max-h-[308px]");
    expect(list.className).toContain("md:overflow-y-auto");
  });

  it("shows the host photo as a plain circle with no backing shape", async () => {
    const el = open({ link: { ...link, host: { ...link.host, photoUrl: "/ada.jpg" } } });
    await flush();
    const photo = el.querySelector('[data-testid="host-panel"] img[src="/ada.jpg"]')!;
    expect(photo.className).toContain("rounded-full");
    expect(photo.parentElement!.querySelector(".bg-accent-yellow")).toBeNull();
  });

  it("shows Next only for the selected slot and moves to details on click", async () => {
    const el = open();
    await flush();
    expect(buttons(el, "Next")).toHaveLength(0);
    click(buttons(el, /10:00 AM/)[0]);
    const next = buttons(el, "Next");
    expect(next.length).toBeGreaterThan(0);
    click(next[0]);
    expect(el.textContent).toContain("Your details");
    expect(el.textContent).toContain("Ada sees your name, email and note with the booking.");
  });

  it("asks for the length again on the host panel when a link has several", async () => {
    const el = open();
    await flush();
    const chip = buttons(el, "15 min")[0];
    click(chip);
    await flush();
    expect(api.fetchSlots).toHaveBeenLastCalledWith("/api/book/ada/general", expect.any(Date), expect.any(Date), 15);
    expect(chip.getAttribute("aria-pressed")).toBe("true");
  });

  describe("a link that opens months ahead", () => {
    beforeEach(() => {
      vi.useFakeTimers({ toFake: ["Date"], now: new Date("2026-12-10T12:00:00Z") });
    });
    afterEach(() => {
      vi.useRealTimers();
    });
    const months = () => api.fetchSlots.mock.calls.map((c) => (c[1] as Date).toISOString().slice(0, 7));
    const openFrom = (month: string | null) =>
      api.fetchSlots.mockImplementation(async (_path: string, from: Date) => ({
        durationMin: 30,
        hostTimezone: "UTC",
        reason: null,
        slots:
          from.toISOString().slice(0, 7) === month
            ? [{ start: `${month}-09T10:00:00.000Z`, end: `${month}-09T10:30:00.000Z`, seatsLeft: 1, full: false }]
            : [],
      }));

    it("finds the first open month one request at a time, then stops", async () => {
      openFrom("2027-03");
      const el = open({ link: { ...link, maxDaysAhead: 180 } });
      await flush();
      await flush();
      expect(el.textContent).toContain("10:00 AM for Ada");
      expect(el.textContent).not.toContain("No open times right now");
      expect(months()).toEqual(["2026-12", "2027-01", "2027-02", "2027-03"]);
    });

    it("looks no further than the link books ahead", async () => {
      openFrom(null);
      const el = open({ link: { ...link, maxDaysAhead: 60 } });
      await flush();
      await flush();
      expect(el.textContent).toContain("No open times right now");
      expect(months()).toEqual(["2026-12", "2027-01", "2027-02"]);
    });

    it("stops at a month that fails to load", async () => {
      api.fetchSlots.mockResolvedValue({ error: "server_error" });
      open({ link: { ...link, maxDaysAhead: 180 } });
      await flush();
      await flush();
      expect(months()).toEqual(["2026-12", "2027-01"]);
    });
  });

  it("shows the empty state when no times are open", async () => {
    api.fetchSlots.mockResolvedValue({ durationMin: 30, hostTimezone: "UTC", reason: "no_times", slots: [] });
    const el = open();
    await flush();
    expect(el.textContent).toContain("No open times right now");
  });
});

describe("office hours", () => {
  it("shows seats left, keeps full slots listed and blocks selecting them", async () => {
    api.fetchSlots.mockResolvedValue({
      durationMin: 30,
      hostTimezone: "UTC",
      reason: null,
      slots: futureSlots([{ full: true, seatsLeft: 0 }, { seatsLeft: 1 }, { seatsLeft: 3 }]),
    });
    const el = open({ link: officeHoursLink });
    await flush();
    expect(el.textContent).toContain("Ada's office hours");
    expect(el.textContent).toContain("Up to 4 people share each time. Guests don't see who else booked.");
    expect(el.textContent).toContain("1 seat left");
    expect(el.textContent).toContain("3 seats left");
    const full = el.querySelector('[aria-disabled="true"]')!;
    expect(full.textContent).toContain("Full");
    expect(full.tagName).toBe("DIV");
    expect(buttons(el, /10:00 AM/)).toHaveLength(0);
  });
});

describe("members-only links", () => {
  const membersOnly = { ...link, audience: "MembersOnly" as const };

  it("asks a signed-out guest to sign in instead of listing times", async () => {
    const el = open({ link: membersOnly });
    await flush();
    expect(el.textContent).toContain("This link is for DALI members");
    expect(buttons(el, "Sign in")[0].getAttribute("href")).toBe(signIn);
    expect(buttons(el, "Sign in")[0].className).toBe(buttonClasses("primary", "md", "mt-6 w-fit"));
    expect(api.fetchSlots).not.toHaveBeenCalled();
  });

  it("lists times for a signed-in member and says no code is needed", async () => {
    const el = open({ link: membersOnly, viewer: member });
    await flush();
    expect(el.textContent).toContain("10:00 AM for Ada");
    expect(el.textContent).toContain("Signed in as Katherine Johnson, so booking needs no email code.");
    expect(el.textContent).toContain("This link is for DALI members only.");
  });
});

describe("details and the email code", () => {
  async function toDetails(viewer = anonymous) {
    const el = open({ viewer });
    await flush();
    click(buttons(el, /10:00 AM/)[0]);
    click(buttons(el, "Next")[0]);
    return el;
  }

  const fill = (el: HTMLElement) => {
    typeInto(el.querySelector('input[autocomplete="name"]')!, "Grace Hopper");
    typeInto(el.querySelector('input[type="email"]')!, "grace@example.org");
  };

  it("holds the time and shows the code panel for a guest", async () => {
    api.holdSlot.mockResolvedValue({ ok: true, bookingId: "b1", heldUntil: "x", needsCode: true });
    const el = await toDetails();
    fill(el);
    click(buttons(el, "Next")[buttons(el, "Next").length - 1]);
    await flush();
    expect(api.holdSlot).toHaveBeenCalledWith(
      "/api/book/ada/general",
      expect.objectContaining({ name: "Grace Hopper", email: "grace@example.org", durationMin: 15 }),
    );
    expect(el.textContent).toContain("A 6-digit code was sent to grace@example.org.");
    expect(el.textContent).toContain("Booking finishes once the code is in.");
  });

  it("fills the six boxes from a paste and books with the code", async () => {
    api.holdSlot.mockResolvedValue({ ok: true, bookingId: "b1", heldUntil: "x", needsCode: true });
    const el = await toDetails();
    fill(el);
    click(el.querySelector('button[type="submit"]')!);
    await flush();
    const boxes = [...el.querySelectorAll<HTMLInputElement>('input[aria-label^="Digit"]')];
    expect(boxes).toHaveLength(6);
    paste(boxes[0], "123 456");
    expect(boxes.map((b) => b.value).join("")).toBe("123456");
  });

  it("advances focus as digits are typed", async () => {
    api.holdSlot.mockResolvedValue({ ok: true, bookingId: "b1", heldUntil: "x", needsCode: true });
    const el = await toDetails();
    fill(el);
    click(el.querySelector('button[type="submit"]')!);
    await flush();
    const boxes = [...el.querySelectorAll<HTMLInputElement>('input[aria-label^="Digit"]')];
    typeInto(boxes[0], "7");
    expect(boxes[0].value).toBe("7");
    expect(document.activeElement).toBe(boxes[1]);
  });

  it("shows a wrong code inline with the tries left and clears the boxes", async () => {
    api.holdSlot.mockResolvedValue({ ok: true, bookingId: "b1", heldUntil: "x", needsCode: true });
    api.verifyCode.mockResolvedValue({ ok: false, error: "bad_code", attemptsLeft: 3 });
    const el = await toDetails();
    fill(el);
    click(el.querySelector('button[type="submit"]')!);
    await flush();
    const boxes = [...el.querySelectorAll<HTMLInputElement>('input[aria-label^="Digit"]')];
    paste(boxes[0], "000000");
    click(el.querySelector('button[type="submit"]')!);
    await flush();
    expect(api.verifyCode).toHaveBeenCalledWith("/api/book/ada/general", "b1", "000000");
    expect(el.querySelector('[role="alert"]')!.textContent).toBe("That code did not match. 3 tries left.");
    expect(boxes.every((b) => b.value === "")).toBe(true);
  });

  it("resends the code", async () => {
    api.holdSlot.mockResolvedValue({ ok: true, bookingId: "b1", heldUntil: "x", needsCode: true });
    api.resendCode.mockResolvedValue({ ok: true });
    const el = await toDetails();
    fill(el);
    click(el.querySelector('button[type="submit"]')!);
    await flush();
    click(buttons(el, "Send a new code")[0]);
    await flush();
    expect(api.resendCode).toHaveBeenCalledWith("/api/book/ada/general", "b1");
    expect(el.textContent).toContain("A new code was sent.");
  });

  it("goes back to the times with a message when the slot was taken", async () => {
    api.holdSlot.mockResolvedValue({ ok: false, error: "slot_taken" });
    const el = await toDetails();
    fill(el);
    click(el.querySelector('button[type="submit"]')!);
    await flush();
    expect(el.textContent).toContain("Ada's open times");
    expect(el.textContent).toContain("That time was just taken. The other times are still open.");
  });

  it("goes back to the times when the hold expired during the code step", async () => {
    api.holdSlot.mockResolvedValue({ ok: true, bookingId: "b1", heldUntil: "x", needsCode: true });
    api.verifyCode.mockResolvedValue({ ok: false, error: "hold_expired" });
    const el = await toDetails();
    fill(el);
    click(el.querySelector('button[type="submit"]')!);
    await flush();
    paste(el.querySelector<HTMLInputElement>('input[aria-label="Digit 1"]')!, "111111");
    click(el.querySelector('button[type="submit"]')!);
    await flush();
    expect(el.textContent).toContain("The held time ran out.");
    expect(el.textContent).toContain("Ada's open times");
  });

  it("books a signed-in member directly with locked details and no code", async () => {
    const booking = {
      bookingId: "b1",
      status: "Confirmed",
      start: futureSlots()[0].start,
      end: futureSlots()[0].end,
      durationMin: 30,
      guestName: "Katherine Johnson",
      timezone: "UTC",
      link,
      meetingUrl: null,
      location: null,
      cancelledBy: null,
      canReschedule: true,
    };
    api.holdSlot.mockResolvedValue({ ok: true, bookingId: "b1", heldUntil: "x", needsCode: false, booking });
    const el = await toDetails(member);
    const name = el.querySelector<HTMLInputElement>('input[autocomplete="name"]')!;
    expect(name.value).toBe("Katherine Johnson");
    expect(name.readOnly).toBe(true);
    expect(el.textContent).not.toContain("EMAIL CODE");
    click(buttons(el, /^Book /)[0]);
    await flush();
    expect(api.holdSlot).toHaveBeenCalledWith(
      "/api/book/ada/general",
      expect.not.objectContaining({ name: expect.anything(), email: expect.anything() }),
    );
    expect(api.verifyCode).not.toHaveBeenCalled();
    expect(el.textContent).toContain("You're booked with Ada");
    expect(el.textContent).toContain("A calendar invite with the Google Meet link was sent to kj@example.edu.");
  });
});
