// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { act } from "react";
import { BookingLinksPage, type BookingLinksPageData } from "~/booking/components/BookingLinksPage";
import type { HostLinkView } from "~/booking/lib/types";
import { bodyText, clickText, flush, mockClipboard, mockFetch, mountPage } from "./harness";

const link = (over: Partial<HostLinkView> = {}): HostLinkView => ({
  id: "l1",
  slug: "chat",
  previousSlugs: [],
  title: "General meeting",
  description: null,
  kind: "OneOnOne",
  durations: [15, 30],
  seats: 1,
  locationKind: "Meet",
  locationText: null,
  roomId: null,
  useWorkingHours: true,
  windows: [],
  minNoticeMin: 1440,
  maxDaysAhead: 60,
  bufferMin: 15,
  dailyCap: null,
  audience: "AnyoneWithLink",
  listed: false,
  artSalt: null,
  pausedAt: null,
  upcomingCount: 2,
  nextBookingAt: null,
  url: "https://os.example.edu/book/ada/chat",
  createdAt: "2026-11-01T00:00:00.000Z",
  ...over,
});

const data = (over: Partial<BookingLinksPageData> = {}): BookingLinksPageData => ({
  links: [link()],
  bookings: [],
  filterLinkId: null,
  bookingPageUrl: "https://os.example.edu/book/ada",
  hoursSummary: "Mon to Fri, 9 AM to 5 PM ET",
  timezone: "America/New_York",
  ...over,
});

const mount = (d: BookingLinksPageData) => mountPage(<BookingLinksPage data={d} />);

const openMenu = async (title: string) => {
  const trigger = document.body.querySelector<HTMLElement>(`button[aria-label='Actions for ${title}']`)!;
  act(() => trigger.click());
  await flush();
  return [...document.body.querySelectorAll("[role='menuitem']")].map((n) => n.textContent?.trim());
};

afterEach(() => vi.unstubAllGlobals());

describe("links list", () => {
  it("shows each link with its summary, audience and upcoming count", async () => {
    await mount(
      data({
        links: [
          link(),
          link({ id: "l2", title: "Design office hours", kind: "OfficeHours", seats: 4, durations: [30], audience: "MembersOnly", upcomingCount: 6 }),
        ],
      }),
    );
    const text = bodyText();
    expect(text).toContain("General meeting");
    expect(text).toContain("One on one · 15 or 30 min · Google Meet");
    expect(text).toContain("Anyone with the link");
    expect(text).toContain("2 upcoming");
    expect(text).toContain("Office hours · 4 seats · 30 min · Google Meet");
    expect(text).toContain("DALI members only");
    expect(text).toContain("6 upcoming");
    expect(document.body.querySelectorAll("[data-link-art]")).toHaveLength(2);
  });

  it("shows the booking page address with a Copy button and a New link action", async () => {
    const clip = mockClipboard();
    await mount(data());
    expect(bodyText()).toContain("os.example.edu/book/ada");
    expect(document.body.querySelector("a[href='/calendar/booking-links/new']")?.textContent).toContain("New link");
    await clickText(document.body, "Copy");
    expect(clip).toHaveBeenCalledWith("https://os.example.edu/book/ada");
  });

  it("copies a link's public address and says so", async () => {
    const clip = mockClipboard();
    await mount(data());
    await clickText(document.body, "Copy link");
    expect(clip).toHaveBeenCalledWith("https://os.example.edu/book/ada/chat");
    expect(bodyText()).toContain("Link copied.");
  });

  it("marks a paused link and offers Resume in place of Copy link", async () => {
    const fetchMock = mockFetch();
    await mount(data({ links: [link({ pausedAt: "2026-11-20T00:00:00.000Z" })] }));
    expect(bodyText()).toContain("Paused");
    expect(bodyText()).not.toContain("Copy link");
    fetchMock.reply(200, { ok: true, link: link() });
    await clickText(document.body, "Resume");
    expect(fetchMock.last()).toEqual({ url: "/api/booking-links/l1/actions", method: "POST", body: { action: "resume" } });
  });
});

describe("row menu", () => {
  it("lists every action for a live link", async () => {
    await mount(data());
    expect(await openMenu("General meeting")).toEqual([
      "Edit",
      "Open booking page",
      "See bookings",
      "Duplicate",
      "Pause link",
      "Delete link",
    ]);
  });

  it("offers Resume link for a paused link", async () => {
    await mount(data({ links: [link({ pausedAt: "2026-11-20T00:00:00.000Z" })] }));
    expect(await openMenu("General meeting")).toContain("Resume link");
  });

  it("points Edit and See bookings at the editor and the filtered list", async () => {
    await mount(data());
    await openMenu("General meeting");
    const hrefs = [...document.body.querySelectorAll<HTMLAnchorElement>("a[role='menuitem']")].map((a) => a.getAttribute("href"));
    expect(hrefs).toEqual(["/calendar/booking-links/l1", "/calendar/booking-links?link=l1#bookings"]);
  });

  it("opens the public booking page in a new tab", async () => {
    const open = vi.spyOn(window, "open").mockReturnValue(null);
    await mount(data());
    await openMenu("General meeting");
    await clickText(document.body, "Open booking page");
    expect(open).toHaveBeenCalledWith("https://os.example.edu/book/ada/chat", "_blank", "noopener");
    open.mockRestore();
  });

  it("pauses a live link", async () => {
    const fetchMock = mockFetch();
    fetchMock.reply(200, { ok: true, link: link() });
    await mount(data());
    await openMenu("General meeting");
    await clickText(document.body, "Pause link");
    expect(fetchMock.last()).toEqual({ url: "/api/booking-links/l1/actions", method: "POST", body: { action: "pause" } });
  });

  it("duplicates a link and opens the copy in the editor", async () => {
    const fetchMock = mockFetch();
    fetchMock.reply(201, { ok: true, link: link({ id: "l9" }) });
    await mount(data());
    await openMenu("General meeting");
    await clickText(document.body, "Duplicate");
    expect(fetchMock.last().body).toEqual({ action: "duplicate" });
    expect(bodyText()).toContain("link editor");
  });
});

describe("delete", () => {
  it("asks plainly when nobody has upcoming meetings and keeps nothing to choose", async () => {
    const fetchMock = mockFetch();
    fetchMock.reply(200, { ok: true, cancelled: 0 });
    await mount(data({ links: [link({ upcomingCount: 0 })] }));
    await openMenu("General meeting");
    await clickText(document.body, "Delete link");
    expect(bodyText()).toContain("Delete General meeting?");
    expect(document.body.querySelector("input[type='radio']")).toBeNull();
    await clickText(document.body, "Delete link", "[role='dialog'] button");
    expect(fetchMock.last()).toEqual({
      url: "/api/booking-links/l1",
      method: "DELETE",
      body: { upcoming: "keep", note: null },
    });
  });

  it("keeps upcoming meetings by default", async () => {
    const fetchMock = mockFetch();
    fetchMock.reply(200, { ok: true, cancelled: 0 });
    await mount(data());
    await openMenu("General meeting");
    await clickText(document.body, "Delete link");
    expect(bodyText()).toContain("2 people have upcoming meetings from it");
    const radios = [...document.body.querySelectorAll<HTMLInputElement>("input[type='radio']")];
    expect(radios.map((r) => r.checked)).toEqual([true, false]);
    expect(document.body.querySelector("textarea")).toBeNull();
    await clickText(document.body, "Delete link", "[role='dialog'] button");
    expect(fetchMock.last().body).toEqual({ upcoming: "keep", note: null });
  });

  it("cancels them with a note when that is chosen", async () => {
    const fetchMock = mockFetch();
    fetchMock.reply(200, { ok: true, cancelled: 2 });
    await mount(data());
    await openMenu("General meeting");
    await clickText(document.body, "Delete link");
    const cancel = document.body.querySelectorAll<HTMLInputElement>("input[type='radio']")[1];
    act(() => cancel.click());
    await flush();
    const note = document.body.querySelector<HTMLTextAreaElement>("textarea")!;
    expect(note).not.toBeNull();
    act(() => {
      Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")!.set!.call(note, "Sorry, the term ended.");
      note.dispatchEvent(new Event("input", { bubbles: true }));
    });
    await clickText(document.body, "Delete link", "[role='dialog'] button");
    expect(fetchMock.last()).toEqual({
      url: "/api/booking-links/l1",
      method: "DELETE",
      body: { upcoming: "cancel", note: "Sorry, the term ended." },
    });
    expect(bodyText()).toContain("2 meetings cancelled");
  });

  it("offers to pause instead from inside the dialog", async () => {
    const fetchMock = mockFetch();
    fetchMock.reply(200, { ok: true, link: link() });
    await mount(data());
    await openMenu("General meeting");
    await clickText(document.body, "Delete link");
    await clickText(document.body, "Pausing the link");
    expect(fetchMock.last().body).toEqual({ action: "pause" });
    expect(document.body.querySelector("[role='dialog']")).toBeNull();
  });
});

describe("first visit", () => {
  it("explains booking links, shows working hours and offers both ways to start", async () => {
    await mount(data({ links: [] }));
    const text = bodyText();
    expect(text).toContain("No booking links yet");
    expect(text).toContain("A booking link lets anyone pick a time from your open hours.");
    expect(text).toContain("Your working hours: Mon to Fri, 9 AM to 5 PM ET");
    expect(document.body.querySelector("a[href='/calendar?settings=hours']")?.textContent).toBe("Edit hours");
    expect(document.body.querySelector("a[href='/calendar/booking-links/new']")).not.toBeNull();
    expect(text).toContain("Create a General meeting link");
    expect(text).toContain("New booking link");
    expect(text).not.toContain("Booked with you");
  });

  it("creates a default General meeting link and opens its editor", async () => {
    const fetchMock = mockFetch();
    fetchMock.reply(201, { ok: true, link: link({ id: "l7" }) });
    await mount(data({ links: [] }));
    await clickText(document.body, "Create a General meeting link");
    expect(fetchMock.last()).toEqual({
      url: "/api/booking-links",
      method: "POST",
      body: { title: "General meeting", kind: "OneOnOne", durations: [15, 30], locationKind: "Meet" },
    });
    expect(bodyText()).toContain("link editor");
  });

  it("sends one create however many times the button is clicked while it is in flight", async () => {
    const fetchMock = mockFetch();
    let respond!: (r: Response) => void;
    fetchMock.fn.mockReturnValueOnce(new Promise<Response>((r) => (respond = r)));
    await mount(data({ links: [] }));
    const button = [...document.body.querySelectorAll<HTMLButtonElement>("button")].find(
      (b) => b.textContent?.trim() === "Create a General meeting link",
    )!;
    act(() => {
      button.click();
      button.click();
    });
    await flush();
    expect(button.disabled).toBe(true);
    act(() => button.click());
    expect(fetchMock.fn).toHaveBeenCalledTimes(1);
    respond(new Response(JSON.stringify({ ok: true, link: link({ id: "l7" }) }), { status: 201 }));
    await flush();
    expect(bodyText()).toContain("link editor");
  });

  it("lets the member try again after a failed create", async () => {
    const fetchMock = mockFetch();
    fetchMock.reply(500, { error: "boom" });
    fetchMock.reply(201, { ok: true, link: link({ id: "l7" }) });
    await mount(data({ links: [] }));
    await clickText(document.body, "Create a General meeting link");
    await clickText(document.body, "Create a General meeting link");
    expect(fetchMock.fn).toHaveBeenCalledTimes(2);
    expect(bodyText()).toContain("link editor");
  });

  it("stays on the page and says so when the link cannot be created", async () => {
    const fetchMock = mockFetch();
    fetchMock.reply(500, { error: "boom" });
    await mount(data({ links: [] }));
    await clickText(document.body, "Create a General meeting link");
    expect(bodyText()).toContain("Couldn't create the link");
    expect(bodyText()).not.toContain("link editor");
  });
});

describe("booked with you", () => {
  const booking = (id: string, over = {}) => ({
    id,
    linkId: "l1",
    linkTitle: "General meeting",
    start: "2026-12-03T16:30:00.000Z",
    end: "2026-12-03T17:00:00.000Z",
    guestName: "Grace Hopper",
    guestEmail: "grace@example.org",
    scheduledMeetingId: "m1",
    ...over,
  });

  it("lists upcoming bookings with the guest, the link and a way to open the meeting", async () => {
    await mount(data({ bookings: [booking("b1")] }));
    const text = bodyText();
    expect(text).toContain("Booked with you");
    expect(text).toContain("next 7 days");
    expect(text).toContain("Thu, Dec 3");
    expect(text).toContain("11:30 AM");
    expect(text).toContain("Grace Hopper");
    expect(text).toContain("grace@example.org");
    expect(document.body.querySelector("a[href='/calendar/meeting/m1']")?.textContent).toBe("Open");
  });

  it("shows seats taken for office hours", async () => {
    const oh = link({ id: "oh", title: "Design office hours", kind: "OfficeHours", seats: 4 });
    await mount(
      data({
        links: [oh],
        bookings: [
          booking("b1", { linkId: "oh", linkTitle: "Design office hours" }),
          booking("b2", { linkId: "oh", linkTitle: "Design office hours", guestName: "Ada" }),
        ],
      }),
    );
    expect(bodyText()).toContain("2 of 4 seats taken");
  });

  it("says when nothing is booked", async () => {
    await mount(data());
    expect(bodyText()).toContain("Nobody has booked time with you in the next 7 days.");
  });

  it("names the link and offers Show all when filtered to one link", async () => {
    await mount(data({ filterLinkId: "l1", bookings: [booking("b1")] }));
    expect(bodyText()).toContain("Bookings for General meeting");
    expect(document.body.querySelector("a[href='/calendar/booking-links']")?.textContent).toBe("Show all");
  });
});
