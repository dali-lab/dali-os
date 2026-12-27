// @vitest-environment jsdom
process.env.TZ = "America/Los_Angeles";

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, type ComponentType } from "react";
import { createRoutesStub, useLocation, useNavigate } from "react-router";
import type { LoaderData } from "~/calendar/lib/types";

vi.mock("~/calendar/lib/calendar-loader.server", () => ({ loadCalendarData: vi.fn() }));
vi.mock("~/calendar/lib/calendar-actions.server", () => ({ submitCalendarAction: vi.fn() }));

import CalendarPage from "~/calendar/routes/calendar";
import { resetParticipantOptionsForTests } from "~/calendar/lib/participant-options";
import { fetchWindow, parseAnchor, viewWindow, weekWindow } from "~/calendar/lib/view-window";
import { DialogProvider } from "~/components/ui/dialog";
import { ToastProvider } from "~/components/ui/toast";
import { FeatureFlagsProvider } from "~/components/FeatureFlags";
import { renderDom } from "~/test-utils/render";

const Page = CalendarPage as unknown as ComponentType;
const NY = "America/New_York";
const ANCHOR = "2026-12-16";
const role = { assignmentType: "ProjectAssignment", roleRefId: "r1", label: "Developer", title: "Developer", hourly: 0 };

function data(over: Partial<LoaderData> = {}, anchor = ANCHOR): LoaderData {
  const at = parseAnchor(anchor);
  const loaded = fetchWindow(NY, at);
  const week = weekWindow(NY, at);
  const range = viewWindow(NY, "week", at);
  return {
    timezone: NY,
    defaultEventBufferMin: 0,
    workingHours: [],
    hasPersistedWorkingHours: false,
    calendarLinks: [],
    generalCalendar: "not-configured",
    generalCalendarName: "DALI",
    weekStartIso: week.start.toISOString(),
    weekEndIso: week.end.toISOString(),
    view: "week",
    rangeStartIso: range.start.toISOString(),
    rangeEndIso: range.end.toISOString(),
    fetchStartIso: loaded.start.toISOString(),
    fetchEndIso: loaded.end.toISOString(),
    externalEvents: [],
    ingestionError: null,
    googleHidden: false,
    hasDirectory: true,
    currentUserId: "me",
    myRoles: [role],
    timeEntries: [],
    canSetSelfCheckIn: false,
    canMarkCoreMeeting: false,
    repeatTerms: [],
    classTerm: null,
    classTerms: [],
    memberClasses: [],
    notTakingClassTermIds: [],
    notTakingClasses: false,
    classDestinations: [],
    timesheetGoogleSync: false,
    defaultEventDest: null,
    defaultEventDurationMin: 60,
    ...over,
  } as unknown as LoaderData;
}

const entry = (startTime: string, endTime: string) => ({
  id: "t1",
  source: "Manual",
  scheduledMeetingId: null,
  occurrenceStart: null,
  sourceEventId: null,
  manualBlockId: null,
  meetingNotePageId: null,
  assignmentType: "ProjectAssignment",
  roleRefId: "r1",
  projectId: null,
  date: `${startTime.slice(0, 10)}T00:00:00.000Z`,
  hours: 1,
  note: "Sprint work",
  startTime,
  endTime,
});
const ENTRY = entry("2026-12-16T19:00:00.000Z", "2026-12-16T20:00:00.000Z");

const invite = {
  id: "ev1",
  eventId: "ev1",
  title: "Standup",
  startIso: "2026-12-16T19:00:00.000Z",
  endIso: "2026-12-16T19:30:00.000Z",
  allDay: false,
  linkId: "l1",
  calendarId: "c1",
  color: null,
  writable: false,
  rsvp: "Pending",
  recurringEventId: null,
  iCalUID: null,
  attendees: [],
  location: null,
  description: null,
  htmlLink: null,
  conferenceUrl: null,
};

let where = "";
let goBack = () => {};
let searchHits: unknown[] = [];
let directory: () => Response;
const sent: Record<string, string>[] = [];

function Where() {
  const location = useLocation();
  const navigate = useNavigate();
  goBack = () => void navigate(-1);
  where = location.pathname + location.search;
  return null;
}

const settle = (ms = 30) =>
  act(async () => {
    await new Promise((r) => setTimeout(r, ms));
  });
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });

async function mount(d: LoaderData, at: string) {
  window.history.replaceState(null, "", at);
  const Stub = createRoutesStub([
    {
      path: "/calendar",
      loader: () => d,
      action: async ({ request }) => {
        sent.push(Object.fromEntries(await request.formData()) as Record<string, string>);
        return { ok: true };
      },
      HydrateFallback: () => null,
      Component: () => (
        <>
          <Where />
          <Page />
        </>
      ),
    },
    { path: "/calendar/rooms", Component: () => <Where /> },
    {
      path: "/api/calendar/search",
      loader: () => ({ local: [], google: searchHits, googleError: null, scope: "near" }),
    },
  ]);
  renderDom(
    <FeatureFlagsProvider flags={{}}>
      <ToastProvider>
        <DialogProvider>
          <Stub initialEntries={[at]} />
        </DialogProvider>
      </ToastProvider>
    </FeatureFlagsProvider>,
  );
  await settle();
  await settle();
}

beforeEach(() => {
  resetParticipantOptionsForTests();
  sent.length = 0;
  searchHits = [];
  directory = () => json({ groups: [], users: [], mentorPairs: [], templates: [], rooms: [], days: [], perUser: [], items: [] });
  vi.stubGlobal("matchMedia", (media: string) => ({
    matches: false,
    media,
    addEventListener() {},
    removeEventListener() {},
  }));
  vi.stubGlobal(
    "ResizeObserver",
    class {
      observe() {}
      unobserve() {}
      disconnect() {}
    },
  );
  vi.stubGlobal("fetch", vi.fn(async () => directory()));
  Element.prototype.scrollIntoView = () => {};
  Object.defineProperty(HTMLElement.prototype, "offsetParent", {
    configurable: true,
    get(this: HTMLElement) {
      return this.parentElement;
    },
  });
});
afterEach(() => {
  vi.unstubAllGlobals();
  window.history.replaceState(null, "", "/");
});

const all = (selector: string) => [...document.querySelectorAll<HTMLElement>(selector)];
const withText = (selector: string, text: string) => all(selector).find((n) => n.textContent?.includes(text))!;
const click = async (el: HTMLElement) => {
  await act(async () => el.click());
  await settle();
};
const press = async (el: Element, key: string) => {
  await act(async () => {
    el.dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true }));
  });
  await settle();
};
const type = async (el: HTMLInputElement | HTMLTextAreaElement, value: string) => {
  await act(async () => {
    Object.getOwnPropertyDescriptor(Object.getPrototypeOf(el), "value")!.set!.call(el, value);
    el.dispatchEvent(new Event("input", { bubbles: true }));
  });
};
const until = async (ready: () => boolean) => {
  for (let i = 0; i < 80 && !ready(); i++) await settle(50);
};
const editor = () => document.querySelector<HTMLElement>("[aria-label='Edit timesheet entry']");

describe("arrow keys", () => {
  it("move between the RSVP answers without paging the calendar", async () => {
    await mount(data({ externalEvents: [invite] as never }), `/calendar?view=week&anchor=${ANCHOR}`);
    await click(withText("[role=button]", "Standup"));
    const going = withText("[role=radio]", "Going");
    act(() => going.focus());
    const before = where;
    await press(going, "ArrowRight");
    expect(where).toBe(before);
    expect(withText("[role=radio]", "Going")).toBeTruthy();
  });

  it("still page the calendar from the page itself", async () => {
    await mount(data(), `/calendar?view=week&anchor=${ANCHOR}`);
    await press(document.body, "ArrowRight");
    expect(where).toContain("anchor=2026-12-20");
  });
});

describe("a device in another zone than the profile", () => {
  it.each([
    ["winter", ANCHOR, "2026-12-16T19:00:00.000Z", "2026-12-16T20:00:00.000Z"],
    ["the day clocks spring forward", "2026-03-08", "2026-03-08T18:00:00.000Z", "2026-03-08T19:00:00.000Z"],
    ["the day clocks fall back", "2026-11-01", "2026-11-01T19:00:00.000Z", "2026-11-01T20:00:00.000Z"],
  ])("keeps an entry's times when only its note changes, in %s", async (_, anchor, start, end) => {
    await mount(data({ timeEntries: [entry(start, end)] as never }, anchor), `/calendar?view=week&anchor=${anchor}&tab=timesheet`);
    await click(withText("[role=button]", "Sprint work"));
    await type(editor()!.querySelector("textarea")!, "Sprint work, reviewed");
    await click([...editor()!.querySelectorAll("button")].find((b) => b.textContent === "Save")!);
    expect(sent.at(-1)).toMatchObject({
      startTime: start,
      endTime: end,
      date: start.slice(0, 10),
      hours: "1",
      note: "Sprint work, reviewed",
    });
  });
});

describe("the list of logged hours", () => {
  it("opens an entry's editor, and closes it when the view changes", async () => {
    await mount(data({ timeEntries: [ENTRY] as never }), `/calendar?view=agenda&anchor=${ANCHOR}&tab=timesheet`);
    await click(withText("button", "Sprint work"));
    expect(editor()).toBeTruthy();
    const backdrop = editor()!.closest<HTMLElement>(".fixed.inset-0")!;
    await act(async () => void backdrop.dispatchEvent(new MouseEvent("mousedown", { bubbles: true })));
    expect(editor()).toBeNull();

    await click(withText("button", "Sprint work"));
    await click(all("[role=radio]").find((n) => n.textContent === "Week")!);
    expect(editor()).toBeNull();
    const before = where;
    await press(document.body, "ArrowRight");
    expect(where).not.toBe(before);
  });
});

describe("a new event link", () => {
  it("opens the form once, not again after coming back to the calendar", async () => {
    await mount(data(), "/calendar?compose=meeting&invite=u1");
    const dialogs = () => all("[role=dialog]").length;
    await until(() => dialogs() > 0);
    expect(dialogs()).toBe(1);
    await click(all("[role=dialog] [aria-label^=Close]")[0]!);
    expect(dialogs()).toBe(0);
    await click(all("a").find((a) => a.textContent === "Timesheet")!);
    expect(where).not.toContain("compose");
    await click(all("a").find((a) => a.textContent === "Rooms")!);
    await act(async () => goBack());
    await settle(300);
    expect(where).toContain("/calendar?");
    expect(dialogs()).toBe(0);
  });
});

describe("searching for an all-day event", () => {
  it("names its own day and opens it", async () => {
    searchHits = [
      {
        id: "g1",
        source: "google",
        title: "Winter holiday",
        startIso: "2026-12-25T00:00:00.000Z",
        endIso: "2026-12-26T00:00:00.000Z",
        allDay: true,
        location: null,
        recurring: false,
      },
    ];
    await mount(data(), `/calendar?view=day&anchor=${ANCHOR}`);
    await click(document.querySelector<HTMLElement>("button[aria-label*='earch']")!);
    await until(() => !!document.querySelector("input[aria-label='Search events']"));
    await type(document.querySelector<HTMLInputElement>("input[aria-label='Search events']")!, "holiday");
    await until(() => !!withText("button", "Winter holiday"));
    const row = withText("button", "Winter holiday");
    expect(row.textContent).toContain("Dec 25");
    await click(row);
    expect(where).toContain("anchor=2026-12-25");
  });
});

describe("Meet with", () => {
  it("does not say nobody matches when the directory failed to load", async () => {
    directory = () => json({ error: "no" }, 500);
    await mount(data(), `/calendar?view=week&anchor=${ANCHOR}`);
    await type(document.querySelector<HTMLInputElement>("input[placeholder='Search people or groups']")!, "ada");
    expect(document.body.textContent).toContain("Couldn't load people and groups. Reload the page to try again.");
    expect(document.body.textContent).not.toContain("No people or groups match");
  });
});
