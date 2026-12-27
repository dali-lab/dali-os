// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act } from "react";
import { LinkEditor, type LinkEditorProps } from "~/booking/components/LinkEditor";
import type { HostLinkView } from "~/booking/lib/types";
import { bodyText, clickText, flush, mockFetch, mountPage } from "./harness";

const link = (over: Partial<HostLinkView> = {}): HostLinkView => ({
  id: "l1",
  slug: "meet",
  previousSlugs: [],
  title: "General meeting",
  description: null,
  kind: "OneOnOne",
  durations: [30],
  seats: 1,
  locationKind: "Meet",
  locationText: null,
  roomId: null,
  useWorkingHours: true,
  windows: [],
  minNoticeMin: 1440,
  maxDaysAhead: 60,
  bufferMin: 15,
  dailyCap: 3,
  audience: "AnyoneWithLink",
  listed: false,
  artSalt: null,
  pausedAt: null,
  upcomingCount: 2,
  nextBookingAt: "2026-12-03T16:30:00.000Z",
  url: "https://os.example.edu/book/ada/meet",
  createdAt: "2026-11-01T00:00:00.000Z",
  ...over,
});

const props = (over: Partial<LinkEditorProps> = {}): LinkEditorProps => ({
  link: link(),
  hostName: "Ada Lovelace",
  hostPhotoUrl: null,
  handle: "ada",
  hoursSummary: "Mon to Fri, 9 AM to 5 PM ET",
  workingDays: [1, 2, 3, 4, 5],
  workingWindows: [1, 2, 3, 4, 5].map((dayOfWeek) => ({ dayOfWeek, startMinute: 540, endMinute: 1020 })),
  busyWeek: { startIso: "2026-12-06T00:00:00.000Z", busy: [] },
  calendarNames: ["ada@example.edu"],
  calendar: { connected: true, syncError: false },
  today: "2026-12-01",
  timezone: "America/New_York",
  ...over,
});

const mount = (p: LinkEditorProps) => mountPage(<LinkEditor {...p} />, { path: "/calendar/booking-links/l1" });

const input = (label: string) => {
  const el =
    document.body.querySelector<HTMLInputElement | HTMLTextAreaElement>(`input[aria-label='${label}']`) ??
    [...document.body.querySelectorAll("label")]
      .find((l) => l.querySelector("span")?.textContent === label)
      ?.querySelector<HTMLInputElement | HTMLTextAreaElement>("input, textarea");
  if (!el) throw new Error(`field "${label}" not found`);
  return el;
};
const type = async (label: string, value: string) => {
  const el = input(label);
  const proto = el instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
  act(() => {
    Object.getOwnPropertyDescriptor(proto, "value")!.set!.call(el, value);
    el.dispatchEvent(new Event("input", { bubbles: true }));
  });
  await flush();
};
const saveButton = () => [...document.body.querySelectorAll("button")].find((b) => b.textContent === "Save changes")!;

let phoneWidth = false;
const stubMatchMedia = () =>
  vi.stubGlobal("matchMedia", (query: string) => ({
    matches: phoneWidth && query === "(max-width: 767px)",
    media: query,
    addEventListener: () => {},
    removeEventListener: () => {},
  }));

beforeEach(() => {
  phoneWidth = false;
  stubMatchMedia();
  vi.stubGlobal(
    "ResizeObserver",
    class {
      observe() {}
      unobserve() {}
      disconnect() {}
    },
  );
});

afterEach(() => vi.unstubAllGlobals());

describe("new link", () => {
  it("offers Cancel and Create link and nothing for an existing link", async () => {
    await mount(props({ link: null }));
    expect(document.body.querySelector("a[href='/calendar/booking-links']")?.textContent).toBe("Cancel");
    expect(bodyText()).toContain("Create link");
    expect(bodyText()).not.toContain("Delete link");
    expect(bodyText()).not.toContain("Taking bookings");
    expect(bodyText()).not.toContain("unsaved");
  });

  it("builds the address from the title until the address is edited", async () => {
    await mount(props({ link: null }));
    await type("Title", "Design office hours");
    expect(input("Link").value).toBe("design-office-hours");
    await type("Link", "oh");
    await type("Title", "Design critique");
    expect(input("Link").value).toBe("oh");
  });

  it("asks for a title before sending anything", async () => {
    const fetchMock = mockFetch();
    await mount(props({ link: null }));
    await clickText(document.body, "Create link");
    expect(bodyText()).toContain("The link needs a title.");
    expect(fetchMock.fn).not.toHaveBeenCalled();
  });

  it("creates the link with the form's values and opens its editor", async () => {
    const fetchMock = mockFetch();
    fetchMock.reply(201, { ok: true, link: link({ id: "l5" }) });
    await mount(props({ link: null }));
    await type("Title", "Studio hours");
    await clickText(document.body, "Create link");
    expect(fetchMock.last().url).toBe("/api/booking-links");
    expect(fetchMock.last().method).toBe("POST");
    expect(fetchMock.last().body).toMatchObject({
      title: "Studio hours",
      slug: "studio-hours",
      kind: "OneOnOne",
      durations: [30],
      locationKind: "Meet",
      useWorkingHours: true,
      minNoticeMin: 1440,
      maxDaysAhead: 60,
      bufferMin: 15,
      dailyCap: null,
      audience: "AnyoneWithLink",
      listed: false,
    });
    expect(bodyText()).toContain("link editor");
  });

  it("stops at an address too short to use, and says so", async () => {
    const fetchMock = mockFetch();
    await mount(props({ link: null }));
    await type("Title", "Studio hours");
    await type("Link", "x");
    await clickText(document.body, "Create link");
    expect(document.body.querySelector("[role='alert']")?.textContent).toBe("The address needs at least 2 characters.");
    expect(input("Link").getAttribute("aria-invalid")).toBe("true");
    expect(fetchMock.fn).not.toHaveBeenCalled();
  });

  it("lets the server pick an address when the new link's was cleared", async () => {
    const fetchMock = mockFetch();
    fetchMock.reply(201, { ok: true, link: link({ id: "l5" }) });
    await mount(props({ link: null }));
    await type("Title", "Studio hours");
    await type("Link", "");
    await clickText(document.body, "Create link");
    expect(fetchMock.last().body).not.toHaveProperty("slug");
  });

  it("shows the server's field error under the address", async () => {
    const fetchMock = mockFetch();
    fetchMock.reply(400, { ok: false, field: "slug", error: "slug_taken" });
    await mount(props({ link: null }));
    await type("Title", "Studio hours");
    await clickText(document.body, "Create link");
    expect(document.body.querySelector("[role='alert']")?.textContent).toContain("already have a link");
    expect(document.body.querySelector("input[aria-label='Link']")?.getAttribute("aria-invalid")).toBe("true");
  });

  it("clears the error once the field changes", async () => {
    const fetchMock = mockFetch();
    fetchMock.reply(400, { ok: false, field: "slug", error: "slug_taken" });
    await mount(props({ link: null }));
    await type("Title", "Studio hours");
    await clickText(document.body, "Create link");
    await type("Link", "studio-2");
    expect(document.body.querySelector("[role='alert']")).toBeNull();
  });
});

describe("fields", () => {
  it("adds seats for office hours only", async () => {
    await mount(props({ link: null }));
    expect(bodyText()).not.toContain("Seats");
    await clickText(document.body, "Office hours", "[role='radio']");
    expect(bodyText()).toContain("Seats");
  });

  it("adds a custom length as its own chip and saves it", async () => {
    const fetchMock = mockFetch();
    fetchMock.reply(200, { ok: true, link: link({ durations: [30, 120] }) });
    await mount(props());
    expect(bodyText()).not.toContain("Minutes");
    await clickText(document.body, "Custom");
    await type("Minutes", "120");
    await clickText(document.body, "Add");
    expect(bodyText()).toContain("120 min");
    expect(bodyText()).not.toContain("Minutes");
    await clickText(document.body, "Save changes");
    expect(fetchMock.last().body).toMatchObject({ durations: [30, 120] });
  });

  it("removes a custom length when its chip is turned off", async () => {
    await mount(props({ link: link({ durations: [30, 120] }) }));
    expect(bodyText()).toContain("120 min");
    await clickText(document.body, "120 min");
    expect(bodyText()).not.toContain("120 min");
  });

  it.each(["7", "0", "500", "abc"])("explains the limits instead of adding %s minutes", async (value) => {
    await mount(props());
    await clickText(document.body, "Custom");
    await type("Minutes", value);
    await clickText(document.body, "Add");
    expect(bodyText()).toContain("Lengths can be 5 to 480 minutes, in steps of 5.");
    expect(saveButton()).toBeUndefined();
  });

  it("stops at eight lengths", async () => {
    await mount(props({ link: link({ durations: [15, 30, 45, 60, 90, 100, 110, 120] }) }));
    await clickText(document.body, "Custom");
    await type("Minutes", "150");
    await clickText(document.body, "Add");
    expect(bodyText()).toContain("A link can offer up to 8 lengths.");
    expect(bodyText()).not.toContain("150 min");
  });

  it("names the calendars that count as busy", async () => {
    await mount(props());
    expect(bodyText()).toContain("anything busy on ada@example.edu, your DALI meetings and your classes");
  });

  it("says plainly when no Google calendar is connected", async () => {
    await mount(props({ calendar: { connected: false, syncError: false }, calendarNames: [] }));
    expect(bodyText()).toContain("Google Calendar is not connected");
  });

  it("shows the working hours line with a way to edit them", async () => {
    await mount(props());
    expect(bodyText()).toContain("Mon to Fri, 9 AM to 5 PM ET");
    expect(document.body.querySelector("a[href='/calendar?settings=hours']")?.textContent).toBe("Edit hours");
  });

  const chooseCustom = async () => {
    act(() => [...document.body.querySelectorAll<HTMLInputElement>("input[name='when']")][1].click());
    await flush();
  };
  const weekWindows = () => document.body.querySelectorAll("[data-testid='windows-week-grid'] button[aria-label*=' to ']");

  it("opens custom hours on the week grid, filled from working hours", async () => {
    await mount(props({ link: null }));
    expect(document.body.querySelector("[data-testid='windows-week-grid']")).toBeNull();
    await chooseCustom();
    expect(weekWindows()).toHaveLength(5);
    expect(document.body.querySelector("button[aria-label='Monday, 9:00 AM to 5:00 PM']")).not.toBeNull();
    expect(bodyText()).toContain("even inside open windows");
  });

  it("keeps a link's own custom windows instead of copying working hours", async () => {
    await mount(props({ link: link({ useWorkingHours: false, windows: [{ dayOfWeek: 2, startMinute: 780, endMinute: 960 }] }) }));
    expect(weekWindows()).toHaveLength(1);
    expect(document.body.querySelector("button[aria-label='Tuesday, 1:00 PM to 4:00 PM']")).not.toBeNull();
  });

  it("clears the grid and copies working hours back in", async () => {
    await mount(props({ link: null }));
    await chooseCustom();
    await clickText(document.body, "Clear");
    expect(weekWindows()).toHaveLength(0);
    await clickText(document.body, "Copy working hours");
    expect(weekWindows()).toHaveLength(5);
  });

  it("opens custom hours on the list view on a phone", async () => {
    phoneWidth = true;
    await mount(props({ link: null }));
    await chooseCustom();
    expect(document.body.querySelector("[data-testid='windows-week-grid']")).toBeNull();
    expect(document.body.querySelectorAll("[aria-label='Start time']")).toHaveLength(5);
  });

  it("edits the same windows in the list view", async () => {
    await mount(props({ link: null }));
    await chooseCustom();
    await clickText(document.body, "List");
    expect(document.body.querySelector("[data-testid='windows-week-grid']")).toBeNull();
    expect(document.body.querySelectorAll("[aria-label='Start time']")).toHaveLength(5);
    act(() => document.body.querySelector<HTMLElement>("button[aria-label='Remove window']")!.click());
    await flush();
    await clickText(document.body, "Add a window");
    await clickText(document.body, "Week");
    expect(weekWindows()).toHaveLength(5);
  });

  it("saves the painted windows", async () => {
    const fetchMock = mockFetch();
    fetchMock.reply(201, { ok: true, link: link({ id: "l9" }) });
    await mount(props({ link: null }));
    await type("Title", "Studio hours");
    await chooseCustom();
    await clickText(document.body, "Clear");
    await clickText(document.body, "Copy working hours");
    await clickText(document.body, "Create link");
    expect(fetchMock.last().body).toMatchObject({
      useWorkingHours: false,
      windows: [1, 2, 3, 4, 5].map((dayOfWeek) => ({ dayOfWeek, startMinute: 540, endMinute: 1020 })),
    });
  });

  it("reports missing windows from the server under the hours", async () => {
    const fetchMock = mockFetch();
    fetchMock.reply(400, { ok: false, field: "windows", error: "invalid" });
    await mount(props({ link: null }));
    await type("Title", "Studio hours");
    await chooseCustom();
    await clickText(document.body, "Clear");
    await clickText(document.body, "Create link");
    expect(document.body.querySelector("[role='alert']")?.textContent).toContain("weekly window");
  });
});

describe("editing a link with bookings", () => {
  it("shows the status line with the upcoming count, the next booking and See bookings", async () => {
    await mount(props());
    expect(bodyText()).toContain("Taking bookings · 2 upcoming");
    expect(bodyText()).toContain("Next: Thu, Dec 3");
    expect(document.body.querySelector("a[href='/calendar/booking-links?link=l1#bookings']")?.textContent).toBe("See bookings");
  });

  it("says Paused for a paused link and offers Resume link", async () => {
    await mount(props({ link: link({ pausedAt: "2026-11-20T00:00:00.000Z" }) }));
    expect(bodyText()).toContain("Paused · 2 upcoming");
    expect(bodyText()).toContain("Resume link");
  });

  it("starts with no save bar and no bookings note", async () => {
    await mount(props());
    expect(saveButton()).toBeUndefined();
    expect(bodyText()).not.toContain("Unsaved changes");
    expect(bodyText()).not.toContain("keep their time and length");
  });

  it("offers to save only once something changed, and explains that bookings keep their time", async () => {
    await mount(props());
    await type("Title", "Chat with Ada");
    expect(bodyText()).toContain("Unsaved changes");
    expect(bodyText()).toContain("The 2 upcoming bookings keep their time and length. Changes apply to new bookings only.");
    await type("Description (optional)", "Questions welcome.");
    expect(saveButton().disabled).toBe(false);
  });

  it("uses the singular note for one upcoming booking and omits it for none", async () => {
    await mount(props({ link: link({ upcomingCount: 1 }) }));
    await type("Title", "x");
    expect(bodyText()).toContain("The upcoming booking keeps its time and length.");
  });

  it("leaves the note out when nothing is booked", async () => {
    await mount(props({ link: link({ upcomingCount: 0, nextBookingAt: null }) }));
    await type("Title", "x");
    expect(bodyText()).not.toContain("keep their time and length");
    expect(bodyText()).not.toContain("keeps its time and length");
  });

  it("warns that the old address keeps working when the address changes", async () => {
    await mount(props());
    expect(bodyText()).not.toContain("keeps working and opens this one");
    await type("Link", "chat");
    expect(bodyText()).toContain("The old link, /book/ada/meet, keeps working and opens this one.");
  });

  it("saves the changes to the link and resets the count", async () => {
    const fetchMock = mockFetch();
    fetchMock.reply(200, { ok: true, link: link({ title: "Chat with Ada" }) });
    await mount(props());
    await type("Title", "Chat with Ada");
    await clickText(document.body, "Save changes");
    expect(fetchMock.last().url).toBe("/api/booking-links/l1");
    expect(fetchMock.last().method).toBe("PATCH");
    expect(fetchMock.last().body).toMatchObject({ title: "Chat with Ada", slug: "meet", durations: [30], dailyCap: 3 });
    expect(bodyText()).toContain("Changes saved.");
  });

  it("pauses the link from the save bar", async () => {
    const fetchMock = mockFetch();
    fetchMock.reply(200, { ok: true, link: link() });
    await mount(props());
    await clickText(document.body, "Pause link");
    expect(fetchMock.last()).toEqual({ url: "/api/booking-links/l1/actions", method: "POST", body: { action: "pause" } });
  });

  it("opens the delete dialog with the keep and cancel choices", async () => {
    await mount(props());
    await clickText(document.body, "Delete link");
    expect(bodyText()).toContain("Delete General meeting?");
    expect(document.body.querySelectorAll("[role='dialog'] input[type='radio']")).toHaveLength(2);
  });

  it("returns to the list after deleting", async () => {
    const fetchMock = mockFetch();
    fetchMock.reply(200, { ok: true, cancelled: 0 });
    await mount(props({ link: link({ upcomingCount: 0, nextBookingAt: null }) }));
    await clickText(document.body, "Delete link");
    await clickText(document.body, "Delete", "[role='dialog'] button");
    expect(fetchMock.last().method).toBe("DELETE");
    expect(bodyText()).toContain("links list");
  });
});

describe("preview", () => {
  it("shows the title, host and highlighted days that follow the hours and limits", async () => {
    await mount(props());
    const preview = document.body.querySelector("aside[aria-label='Preview']")!;
    expect(preview.textContent).toContain("What guests see");
    expect(preview.textContent).toContain("General meeting");
    expect(preview.textContent).toContain("Ada Lovelace · 30 min · Google Meet");
    expect(preview.textContent).toContain("December 2026");
    const open = [...preview.querySelectorAll("[data-open='true']")].map((n) => n.textContent);
    expect(open[0]).toBe("2");
    expect(open).not.toContain("5");
  });

  it("follows the title as it is typed and links to the live page", async () => {
    await mount(props());
    await type("Title", "Chat with Ada");
    expect(document.body.querySelector("aside")?.textContent).toContain("Chat with Ada");
    expect(document.body.querySelector("aside a")?.getAttribute("href")).toBe("https://os.example.edu/book/ada/meet");
  });

  it("has no booking page link before the link exists", async () => {
    await mount(props({ link: null }));
    expect(document.body.querySelector("aside a")).toBeNull();
  });
});

describe("discarding", () => {
  it("clears the error with the edit", async () => {
    await mount(props());
    await type("Title", "");
    await act(async () => saveButton().click());
    await flush();
    expect(bodyText()).toContain("The link needs a title.");
    await clickText(document.body, "Discard");
    expect(input("Title").value).toBe("General meeting");
    expect(bodyText()).not.toContain("The link needs a title.");
  });
});

describe("saving an existing link's address", () => {
  it.each([
    ["", "The address needs at least 2 characters."],
    ["x", "The address needs at least 2 characters."],
    ["api", "That word is reserved. Try another address."],
  ])("refuses %j instead of keeping the old one and saying it saved", async (slug, line) => {
    const fetchMock = mockFetch();
    await mount(props());
    await type("Link", slug);
    await clickText(document.body, "Save changes");
    expect(document.body.querySelector("[role='alert']")?.textContent).toBe(line);
    expect(fetchMock.fn).not.toHaveBeenCalled();
    expect(input("Link").value).toBe(slug);
  });
});
