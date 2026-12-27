// @vitest-environment jsdom
import { act, createElement } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createRoutesStub } from "react-router";
import { click, renderDom } from "~/test-utils/render";
import { ToastProvider } from "~/components/ui/toast";
import { DialogProvider } from "~/components/ui/dialog";
import type { AttendanceCard, AttendanceCardAttendee } from "~/lib/attendance-feed.server";

vi.mock("~/lib/db.server", () => ({ prisma: {} }));
vi.mock("~/lib/auth", () => ({ requireAuth: vi.fn(), isLabMemberSession: vi.fn() }));
vi.mock("~/lib/attendance-feed.server", () => ({ loadAttendanceFeed: vi.fn() }));
vi.mock("~/calendar/lib/attendance-write.server", () => ({ setAttendanceStatus: vi.fn() }));
vi.mock("~/calendar/lib/attendance-response.server", () => ({ attendanceResultResponse: vi.fn() }));
vi.mock("~/calendar/components/EditMeetingModal", () => ({ EditMeetingModal: () => null }));

import AttendancePage, { RULE_LINE, UPCOMING_FOOTER } from "../attendance";

const START = "2026-12-10T20:00:00.000Z";
const END = "2026-12-10T21:00:00.000Z";

function person(userId: string, over: Partial<AttendanceCardAttendee> = {}): AttendanceCardAttendee {
  return {
    userId,
    name: `${userId} Lee`,
    photoUrl: null,
    optional: false,
    status: "Here",
    present: true,
    late: false,
    reason: null,
    source: "Marker",
    markedByUserId: "org",
    markedByName: "Ada Lin",
    markedAfterMeeting: false,
    checkedInAt: null,
    arrivedAt: null,
    markedAt: null,
    lastChange: null,
    before: null,
    ...over,
  };
}

function card(over: Partial<AttendanceCard> = {}): AttendanceCard {
  return {
    id: "m1:1",
    meetingId: "m1",
    occurrenceStart: START,
    title: "Design sync",
    typeLabel: "Sync",
    scope: "Evergreen",
    startsAt: START,
    endsAt: END,
    started: true,
    isPast: true,
    viewerId: "viewer",
    organizerName: "Ada Lin",
    selfCheckIn: false,
    checkInOpensAt: null,
    invited: 7,
    checkedIn: 5,
    summary: { here: 5, late: 1, absent: 1, excused: 1, notMarked: 1, optionalNotCounted: 1, denominator: 7, rate: 5 / 7 },
    optionalCount: 2,
    attendanceNotTaken: false,
    viewerPresent: false,
    viewerStatus: null,
    canManage: false,
    canSeeTimes: false,
    canChange: false,
    changesClosedAt: "2026-12-17T21:00:00.000Z",
    changesClosed: false,
    canEdit: false,
    tracked: false,
    savesToGoogle: false,
    recurring: false,
    pendingRequests: [],
    attendees: [
      person("ava", { late: true }),
      person("riley", { optional: true }),
      person("jordan", { status: "Absent", present: false }),
      person("zoe", { status: "Excused", present: false, reason: "Midterm exam" }),
      person("theo", { status: null, present: false, source: null }),
      person("noor", { status: null, present: false, source: null, optional: true }),
    ],
    ...over,
  };
}

function render(events: AttendanceCard[]) {
  const Page = () =>
    createElement(ToastProvider, null, createElement(DialogProvider, null, createElement(AttendancePage as never)));
  const Stub = createRoutesStub([
    { path: "/attendance", Component: Page, loader: () => ({ events, nextCursor: null, q: "" }) },
  ]);
  return renderDom(createElement(Stub, { initialEntries: ["/attendance"] }));
}

const settle = () =>
  act(async () => {
    await new Promise((res) => setTimeout(res, 0));
  });

function expand(container: HTMLElement, title = "Design sync") {
  const toggle = Array.from(container.querySelectorAll("button[aria-expanded]")).find((b) =>
    b.textContent?.includes(title),
  );
  click(toggle!);
}

const section = (container: HTMLElement, label: string) =>
  container.querySelector(`section[aria-label="${label}"]`) as HTMLElement | null;

let fetchMock: ReturnType<typeof vi.fn>;
beforeEach(() => {
  fetchMock = vi.fn();
  vi.stubGlobal("fetch", fetchMock);
});
afterEach(() => {
  vi.unstubAllGlobals();
  document.body.innerHTML = "";
});

describe("cancelling an event", () => {
  const future = (id: string, title: string) =>
    card({ id, meetingId: id, title, started: false, isPast: false, canEdit: true, canManage: true });

  async function open(cancel: () => Response) {
    const live = { events: [future("m1", "Design sync")] };
    const Page = () =>
      createElement(ToastProvider, null, createElement(DialogProvider, null, createElement(AttendancePage as never)));
    const Stub = createRoutesStub([
      { path: "/attendance", Component: Page, loader: () => ({ ...live, nextCursor: "c1", q: "" }) },
      { path: "/api/scheduled-meetings/:id/cancel", action: cancel },
    ]);
    fetchMock.mockImplementation(async (url: string) =>
      String(url).startsWith("/api/attendance/feed")
        ? Response.json({ items: [future("m2", "Older review")], nextCursor: null })
        : Response.json({ notes: null }),
    );
    const { container } = renderDom(createElement(Stub, { initialEntries: ["/attendance"] }));
    await settle();
    const button = (text: RegExp, within: ParentNode = document.body) =>
      Array.from(within.querySelectorAll("button, [role=menuitem]")).find((b) =>
        text.test(b.textContent || b.getAttribute("aria-label") || ""),
      ) as HTMLElement;
    await act(async () => button(/^(Load|Show) more/).click());
    await settle();
    expect(container.textContent).toContain("Older review");
    expand(container, "Older review");
    const options = Array.from(container.querySelectorAll<HTMLElement>("button[aria-label='Event options']"));
    await act(async () => options.at(-1)!.click());
    await act(async () => button(/^Cancel/, document.querySelector("[role=menu]")!).click());
    await settle();
    await act(async () => button(/^Cancel/, document.querySelector("[role=dialog]")!).click());
    await settle();
    await settle();
    return container;
  }

  it("takes a card off an older page once it is cancelled", async () => {
    const container = await open(() => Response.json({ ok: true }));
    expect(container.textContent).not.toContain("Older review");
  });

  it("says why when it is refused, and keeps the card", async () => {
    const container = await open(() => Response.json({ error: "Only the organizer can cancel this" }, { status: 403 }));
    expect(document.body.textContent).toContain("Only the organizer can cancel this");
    expect(container.textContent).toContain("Older review");
  });
});

describe("Attendance page", () => {
  it("shows the empty state when there are no events", async () => {
    const { container } = render([]);
    await settle();
    expect(container.textContent).toContain("No attendance events yet");
  });

  it("summarizes each sitting as here over expected, with excused and optional", async () => {
    const { container } = render([card()]);
    await settle();
    expect(container.textContent).toContain(RULE_LINE);
    expect(container.textContent).toContain("5 of 7 here");
    expect(container.textContent).toContain("1 excused · 2 optional");
    expect(container.textContent).toContain("Organizer Ada Lin · Evergreen");
  });

  it("puts absent people in the summary line", async () => {
    const { container } = render([card()]);
    await settle();
    expect(container.querySelector("[data-testid=attendance-card-summary]")!.textContent).toBe(
      "5 of 7 here · 1 absent · 1 excused · 2 optional",
    );
  });

  it("lists a meeting in progress under Happening now, not Upcoming", async () => {
    const { container } = render([
      card({ id: "live", title: "Live one", isPast: false, started: true }),
      card({ id: "soon", title: "Later one", isPast: false, started: false }),
    ]);
    await settle();
    expect(section(container, "Happening now")!.textContent).toContain("Live one");
    expect(section(container, "Upcoming")!.textContent).not.toContain("Live one");
    expect(section(container, "Upcoming")!.textContent).toContain("Later one");
  });

  it("shows an upcoming sitting as invited, not as nobody here", async () => {
    const { container } = render([card({ isPast: false, started: false, invited: 6 })]);
    await settle();
    expect(container.querySelector("[data-testid=attendance-card-summary]")!.textContent).toContain("6 invited");
    expect(container.textContent).not.toContain("of 7 here");
    expand(container);
    expect(section(container, "Invited")).not.toBeNull();
    expect(section(container, "Not marked")).toBeNull();
    expect(container.textContent).not.toContain("Counts as not here");
  });

  it("labels people absent when self check-in closed apart from other absences", async () => {
    const closed = person("drew", { status: "Absent", present: false, source: "System", markedByUserId: null, markedByName: null });
    const { container } = render([card({ selfCheckIn: true, attendees: [...card().attendees, closed] })]);
    await settle();
    expand(container);
    expect(section(container, "Marked absent at close")!.textContent).toContain("drew Lee");
    expect(section(container, "Absent")!.textContent).not.toContain("drew Lee");
    expect(section(container, "Absent")!.textContent).toContain("jordan Lee");
  });

  it("shows pending Can’t make it requests on the card, apart from Not marked", async () => {
    const { container } = render([
      card({ pendingRequests: [{ id: "r1", userId: "theo", name: "theo Lee", reason: "Exam at 3" }] }),
    ]);
    await settle();
    expand(container);
    expect(section(container, "Can’t make it")!.textContent).toContain("“Exam at 3”");
    expect(section(container, "Not marked")).toBeNull();
  });

  it("centers each row so Change lines up with the name", async () => {
    const { container } = render([card({ canChange: true, canManage: true })]);
    await settle();
    expand(container);
    const row = container.querySelector("[data-testid=attendance-roster-row]")!;
    expect(row.className).toContain("items-center");
    expect(row.className).not.toContain("items-start");
  });

  it("offers Recently marked only to someone who sees marked times", async () => {
    const sortLabels = async (cards: AttendanceCard[]) => {
      const { container } = render(cards);
      await settle();
      const trigger = container.querySelector<HTMLElement>('[aria-label="Sort attendees"]')!;
      click(trigger);
      await settle();
      const text = document.body.textContent ?? "";
      document.body.innerHTML = "";
      return text;
    };
    expect(await sortLabels([card()])).not.toContain("Recently marked first");
    expect(await sortLabels([card({ canSeeTimes: true })])).toContain("Recently marked first");
  });

  it("splits the roster into Here, Absent, Excused, Not marked and Optional", async () => {
    const { container } = render([card()]);
    await settle();
    expand(container);
    expect(section(container, "Here")!.textContent).toContain("Here · 2");
    expect(section(container, "Here")!.textContent).toContain("Late");
    expect(section(container, "Here")!.textContent).toContain("Optional");
    expect(section(container, "Absent")!.textContent).toContain("jordan Lee");
    expect(section(container, "Excused")!.textContent).toContain("Midterm exam");
    expect(section(container, "Not marked")!.textContent).toContain("Counts as not here");
    expect(section(container, "Optional, not counted")!.textContent).toContain("noor Lee");
  });

  it("tells an attendee only they see their own time, and shows their status", async () => {
    const own = person("viewer", { source: "SelfCheckIn", checkedInAt: "2026-12-10T19:58:00.000Z" });
    const { container } = render([card({ attendees: [...card().attendees, own] })]);
    await settle();
    expect(container.textContent).toContain("You checked in");
    expand(container);
    expect(container.textContent).toContain("Only you see your own check-in time.");
    expect(container.querySelector('button[aria-label^="Change "]')).toBeNull();
  });

  it("tells a time viewer to hover for arrival times", async () => {
    const { container } = render([card({ canSeeTimes: true, canManage: true, canChange: true })]);
    await settle();
    expand(container);
    expect(container.textContent).toContain("Hover a name to see when they arrived.");
    expect(container.textContent).toContain("Mark attendance");
  });

  it("offers no Mark attendance on an upcoming sitting, and says statuses come once it starts", async () => {
    const { container } = render([
      card({ isPast: false, started: false, canManage: true, canSeeTimes: true, canChange: false }),
    ]);
    await settle();
    expect(container.textContent).not.toContain("Mark attendance");
    expand(container);
    expect(container.textContent).toContain(UPCOMING_FOOTER);
    expect(container.textContent).not.toContain("Hover a name");
  });

  it("offers Mark attendance on a meeting in progress", async () => {
    const { container } = render([card({ isPast: false, started: true, canManage: true, canChange: false })]);
    await settle();
    expect(container.textContent).toContain("Mark attendance");
  });

  it("shows no mark button at all once a marker’s change window has closed", async () => {
    const { container } = render([card({ canManage: true, changesClosed: true, canChange: false })]);
    await settle();
    expect(container.textContent).not.toContain("Mark attendance");
    expect(container.querySelector('a[aria-label="Open meeting"]')).toBeNull();
  });

  it("joins every count on the summary line with the same separator", async () => {
    const { container } = render([
      card({ pendingRequests: [{ id: "r1", userId: "theo", name: "theo Lee", reason: "Exam" }] }),
    ]);
    await settle();
    expect(container.querySelector("[data-testid=attendance-card-summary]")!.textContent).toBe(
      "5 of 7 here · 1 absent · 1 excused · 1 can’t make it · 2 optional",
    );
  });

  it("flags a sitting whose attendance was never taken", async () => {
    const { container } = render([card({ attendanceNotTaken: true })]);
    await settle();
    expect(container.textContent).toContain("Attendance not taken");
  });

  it("says when self check-in opens for an upcoming sitting", async () => {
    const { container } = render([
      card({ isPast: false, started: false, selfCheckIn: true, checkInOpensAt: "2026-12-20T19:45:00.000Z" }),
    ]);
    await settle();
    expect(container.textContent).toContain("Check-in opens");
    expect(container.textContent).not.toContain("of 7 here");
  });

  it("locks rows for a marker after 7 days, keeping the hover card", async () => {
    const fixed = person("maya", {
      markedAfterMeeting: true,
      lastChange: {
        fromStatus: "Absent",
        toStatus: "Here",
        fromLate: false,
        toLate: false,
        actorName: "Riley Park",
        reason: "Forgot to scan",
        source: "Marker",
        at: null,
      },
    });
    const { container } = render([card({ canManage: true, changesClosed: true, canChange: false, attendees: [fixed] })]);
    await settle();
    expand(container);
    expect(container.textContent).toContain("Changes closed Dec 17. Core can still change this.");
    expect(container.querySelector('button[aria-label^="Change "]')).toBeNull();
    const name = Array.from(container.querySelectorAll("span[tabindex='0']")).find((s) => s.textContent === "maya Lee")!;
    await act(async () => {
      (name as HTMLElement).focus();
    });
    const hover = document.body.querySelector('[data-testid="attendance-hover-card"]');
    expect(hover?.textContent).toContain("marked after the meeting");
    expect(hover?.textContent).toContain("Changed from Absent by Riley Park");
    expect(hover?.textContent).toContain("Forgot to scan");
  });

  it("lets Core change a row after the window, and shows who got there first on a conflict", async () => {
    fetchMock.mockImplementation(async (url: string) =>
      url.startsWith("/api/scheduled-meetings/")
        ? new Response(
            JSON.stringify({ error: "conflict", current: { status: "Here", late: false, markedByUserId: "org" } }),
            { status: 409 },
          )
        : new Response(JSON.stringify({ card: null }), { status: 404 }),
    );
    const { container } = render([
      card({ canManage: true, changesClosed: true, canChange: true, attendees: [person("jordan", { status: "Absent", present: false })] }),
    ]);
    await settle();
    expand(container);
    click(container.querySelector('button[aria-label="Change jordan Lee"]')!);
    const form = document.body.querySelector('[data-testid="change-form"]') as HTMLElement;
    expect(form.textContent).not.toContain("You can change this until");
    const textarea = form.querySelector("textarea")!;
    await act(async () => {
      const setter = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")!.set!;
      setter.call(textarea, "Was there");
      textarea.dispatchEvent(new Event("input", { bubbles: true }));
    });
    const save = Array.from(form.querySelectorAll("button")).find((b) => b.textContent === "Save")!;
    await act(async () => {
      save.click();
      await new Promise((res) => setTimeout(res, 0));
    });
    await settle();
    const [, init] = fetchMock.mock.calls.find(([u]) => String(u).startsWith("/api/scheduled-meetings/m1/attendance"))!;
    expect(JSON.parse(init.body)).toMatchObject({
      userId: "jordan",
      occurrenceStart: START,
      status: "here",
      late: false,
      reason: "Was there",
      note: "",
      expectedStatus: "absent",
    });
    expect(document.body.textContent).toContain("jordan Lee was just marked Here by Ada Lin.");
  });

  it("shows the deadline in the change popover before the window closes", async () => {
    const { container } = render([card({ canManage: true, canChange: true })]);
    await settle();
    expand(container);
    click(container.querySelector('button[aria-label="Change jordan Lee"]')!);
    expect(document.body.querySelector('[data-testid="change-form"]')!.textContent).toContain(
      "You can change this until Dec 17",
    );
  });
});
