// @vitest-environment jsdom
process.env.TZ = "America/Los_Angeles";

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, type ComponentProps } from "react";
import { createRoutesStub } from "react-router";
import { DialogProvider } from "~/components/ui/dialog";
import { ToastProvider } from "~/components/ui/toast";
import { renderDom } from "~/test-utils/render";
import type { SchedulingData } from "~/calendar/lib/types";
import type { ScheduleWeekGrid as Grid } from "~/calendar/components/scheduling";

vi.mock("~/rooms/components/RoomLocationField", () => ({ RoomLocationField: () => null }));
vi.mock("~/components/notebooks/use-note-templates", () => ({ useNoteTemplates: () => ({ templates: [] }) }));

import { CreateEventModal } from "~/calendar/components/CreateEventModal";
import { EditMeetingModal } from "~/calendar/components/EditMeetingModal";
import { LogHoursDialog } from "~/calendar/components/timesheet";
import { EventRsvpControl } from "~/calendar/components/WeekGrid";
import { ScheduleWeekGrid } from "~/calendar/components/scheduling";
import { HOUR_PX } from "~/calendar/lib/event-block";
import { zonedDayStartUtc } from "~/lib/timezone";

const NY = "America/New_York";
const role = { assignmentType: "ProjectAssignment", roleRefId: "r1", label: "Developer", title: "Developer", hourly: 0 };
const ada = { id: "u1", firstName: "Ada", lastName: "Lovelace", daliEmail: null };

const schedulingData = {
  groups: [],
  mentorPairs: [],
  users: [ada],
  calendarLinks: [],
  myRoles: [role],
  currentUserId: "me",
  defaultEventDest: null,
  timezone: NY,
  workingHours: [],
  hasPersistedWorkingHours: false,
  weekStartIso: "2026-12-13T05:00:00.000Z",
} as unknown as SchedulingData;

let posts: { url: string; body: Record<string, unknown> }[] = [];
let forms: Record<string, string>[] = [];
let meetingStart = "";

const settle = (ms = 20) =>
  act(async () => {
    await new Promise((r) => setTimeout(r, ms));
  });
const json = (body: unknown) =>
  new Response(JSON.stringify(body), { status: 200, headers: { "Content-Type": "application/json" } });

const editContext = () => ({
  viewer: { userId: "me", timezone: NY, workingHours: [], workingHoursEnabled: false },
  meeting: {
    id: "m1",
    title: "Weekly sync",
    startTime: meetingStart,
    durationMinutes: 60,
    recurrenceRule: null,
    location: null,
    roomIds: [],
    description: null,
    scopeType: "Custom",
    groupId: null,
    participantUserIds: [],
    guestEmails: [],
    googleSynced: false,
    organizerId: "me",
    upcoming: true,
  },
  options: { users: [ada], groups: [] },
});

async function mount(node: React.ReactNode) {
  const Stub = createRoutesStub([
    {
      path: "/calendar",
      Component: () => <>{node}</>,
      action: async ({ request }) => {
        forms.push(Object.fromEntries(await request.formData()) as Record<string, string>);
        return { ok: true };
      },
    },
  ]);
  renderDom(
    <ToastProvider>
      <DialogProvider>
        <Stub initialEntries={["/calendar"]} />
      </DialogProvider>
    </ToastProvider>,
  );
  await settle();
}

const button = (text: string) =>
  [...document.querySelectorAll("button")].find((b) => b.textContent === text) as HTMLButtonElement;
const click = async (el: HTMLElement) => {
  await act(async () => el.click());
  await settle();
};
const type = async (el: HTMLInputElement | HTMLTextAreaElement, value: string) => {
  await act(async () => {
    Object.getOwnPropertyDescriptor(Object.getPrototypeOf(el), "value")!.set!.call(el, value);
    el.dispatchEvent(new Event("input", { bubbles: true }));
  });
};

beforeEach(() => {
  posts = [];
  forms = [];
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
  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: string, init?: RequestInit) => {
      const url = String(input);
      if (init?.method === "POST") posts.push({ url, body: JSON.parse(String(init.body)) });
      if (url.endsWith("/edit-context")) return json(editContext());
      if (url.endsWith("/group-availability")) return json({ days: [], perUser: [], ...availability });
      return json({ ok: true, meeting: { id: "m1" }, notifiedCount: 0, notebook: null, kind: "new", newPath: "" });
    }),
  );
  Element.prototype.scrollIntoView = () => {};
});
afterEach(() => vi.unstubAllGlobals());

let availability: object = {};

const TIMES = [
  ["winter", "2026-12-16T14:00", "2026-12-16T15:00", "2026-12-16T19:00:00.000Z"],
  ["after clocks spring forward", "2026-03-08T14:00", "2026-03-08T15:00", "2026-03-08T18:00:00.000Z"],
  ["before clocks fall back", "2026-10-31T14:00", "2026-10-31T15:00", "2026-10-31T18:00:00.000Z"],
  ["after clocks fall back", "2026-11-01T14:00", "2026-11-01T15:00", "2026-11-01T19:00:00.000Z"],
] as const;

describe("creating", () => {
  const create = (startLocal: string, endLocal: string, over: Partial<ComponentProps<typeof CreateEventModal>> = {}) =>
    mount(
      <CreateEventModal
        data={schedulingData}
        startLocal={startLocal}
        endLocal={endLocal}
        initialUserIds={["u1"]}
        onClose={() => {}}
        {...over}
      />,
    );
  const created = () => posts.find((p) => p.url === "/api/scheduled-meetings")!.body;

  it.each(TIMES)("sends the meeting's time in the profile zone, %s", async (_, start, end, startIso) => {
    await create(start, end);
    await click(button("Create meeting"));
    expect(created()).toMatchObject({ startTime: startIso, durationMinutes: 60 });
  });

  it("logs an evening meeting on the day it was held", async () => {
    await create("2026-12-16T20:00", "2026-12-16T21:00");
    const label = [...document.querySelectorAll("label")].find((l) => /timesheet/i.test(l.textContent ?? ""))!;
    await click(label.querySelector("input")!);
    await click([...document.querySelectorAll("button")].find((b) => b.textContent?.includes("Pick a role"))!);
    await click(document.querySelector<HTMLElement>("[role=option]")!);
    await type(
      [...document.querySelectorAll("textarea")].find((t) => t.closest("div")?.textContent?.includes("What did you work on"))!,
      "Planning",
    );
    await click(button("Create meeting"));
    expect(created()).toMatchObject({ startTime: "2026-12-17T01:00:00.000Z" });
    expect(forms.at(-1)).toMatchObject({ intent: "add-time-entry", date: "2026-12-16", hours: "1" });
  });
});

describe("editing a meeting", () => {
  it.each(TIMES)("keeps its time when only the title changes, %s", async (_, _start, _end, startIso) => {
    meetingStart = startIso;
    await mount(<EditMeetingModal meetingId="m1" onClose={() => {}} />);
    expect(document.querySelector<HTMLInputElement>("input[aria-label='Start time']")!.value).toMatch(/^2:00 ?PM$/i);
    expect(document.querySelector<HTMLInputElement>("input[aria-label='End time']")!.value).toMatch(/^3:00 ?PM$/i);
    await type(document.querySelector<HTMLInputElement>("input[value='Weekly sync']")!, "Weekly check-in");
    await click(button("Save changes"));
    const body = posts.find((p) => p.url.endsWith("/update"))!.body;
    expect(body).toMatchObject({ title: "Weekly check-in", startTime: startIso, durationMinutes: 60 });
  });
});

describe("proposing a time", () => {
  it.each(TIMES)("starts from the event's time in the profile zone, and sends it back unmoved, %s", async (_, _start, _end, startIso) => {
    await mount(
      <EventRsvpControl
        rsvp={{ via: "notification", status: "Pending", notificationId: "n1" } as never}
        meetingId="m1"
        eventStartIso={startIso}
        timezone={NY}
      />,
    );
    await click(button("Propose new time"));
    expect([...document.querySelectorAll("input")].map((i) => i.value).join(" ")).toMatch(/\b2:00 ?PM/i);
    await click(button("Propose time"));
    expect(posts.at(-1)).toMatchObject({ url: "/api/scheduled-meetings/m1/propose-time", body: { proposedStart: startIso } });
  });
});

describe("logging hours", () => {
  it.each(TIMES)("sends the profile zone's instants, %s", async (_, startLocal, endLocal, startIso) => {
    await mount(
      <LogHoursDialog startLocal={startLocal} endLocal={endLocal} timezone={NY} myRoles={[role] as never} onClose={() => {}} />,
    );
    await type(document.querySelector("textarea")!, "Sprint work");
    await act(async () => document.querySelector("form")!.requestSubmit());
    await settle();
    expect(forms.at(-1)).toMatchObject({ startTime: startIso, date: startLocal.slice(0, 10), hours: "1" });
  });
});

describe("the availability grid", () => {
  const grid = (weekStart: Date, over: Partial<ComponentProps<typeof Grid>>) => (
    <ScheduleWeekGrid
      participantIds={["u1"]}
      users={[ada]}
      workingHours={[]}
      workingHoursEnabled={false}
      durationMinutes={60}
      timezone={NY}
      weekStartIso={weekStart.toISOString()}
      weekEndIso={new Date(weekStart.getTime() + 7 * 86_400_000).toISOString()}
      {...over}
    />
  );
  const freeAt = (startIso: string) => ({
    perUser: [
      {
        userId: "u1",
        hasCalendar: true,
        free: [{ startIso, endIso: new Date(Date.parse(startIso) + 3_600_000).toISOString() }],
        working: [{ startIso, endIso: new Date(Date.parse(startIso) + 3_600_000).toISOString() }],
      },
    ],
  });

  it.each([
    ["winter", [2026, 12, 13], "2026-12-16T19:00:00.000Z", "2026-12-16T14:00", "2026-12-16T15:00"],
    ["the week clocks spring forward", [2026, 3, 8], "2026-03-08T18:00:00.000Z", "2026-03-08T14:00", "2026-03-08T15:00"],
    ["the week clocks fall back", [2026, 11, 1], "2026-11-01T19:00:00.000Z", "2026-11-01T14:00", "2026-11-01T15:00"],
  ] as const)("counts a person free at the time the grid shows, %s", async (_, [y, m, d], startIso, start, end) => {
    availability = freeAt(startIso);
    await mount(grid(zonedDayStartUtc(y, m, d, NY), { selectedStartLocal: start, selectedEndLocal: end }));
    await settle(50);
    expect(document.body.textContent).toContain("Free, 1");
    availability = {};
  });

  it.each([
    ["keeps the meeting's length", 45, "2026-12-16T09:45"],
    ["starts with half an hour before a time is set", 0, "2026-12-16T09:30"],
  ])("%s when a start time is picked by keyboard", async (_, durationMinutes, end) => {
    availability = freeAt("2026-12-16T14:00:00.000Z");
    const onSelectRange = vi.fn();
    await mount(grid(zonedDayStartUtc(2026, 12, 13, NY), { onSelectRange, durationMinutes }));
    await settle(50);
    const wed = document.querySelector<HTMLElement>("[aria-label='Wed availability']")!;
    expect(wed.getAttribute("aria-valuetext")).toBe("Wed 9:00 AM – 9:15 AM, 1/1 free. Free: Ada Lovelace");
    await act(async () => void wed.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true })));
    expect(onSelectRange).toHaveBeenCalledWith("2026-12-16T09:00", end);
    availability = {};
  });

  it("has nobody to name without a person by person answer", async () => {
    availability = { perUser: undefined };
    await mount(grid(zonedDayStartUtc(2026, 12, 13, NY), {}));
    await settle(50);
    expect(document.querySelector("[role=slider]")).toBeNull();
    availability = {};
  });

  it("names a suggested time by the hour it picks", async () => {
    vi.spyOn(Date, "now").mockReturnValue(Date.parse("2026-12-13T05:00:00.000Z"));
    availability = freeAt("2026-12-16T19:00:00.000Z");
    const onSelectRange = vi.fn();
    await mount(grid(zonedDayStartUtc(2026, 12, 13, NY), { onSelectRange, enableOptimalTimes: true, compact: true }));
    await settle(50);
    const time = document.querySelector<HTMLElement>("[aria-label='Best times'] button[aria-pressed]")!;
    expect(time.textContent).toBe("Wed 2:00 PMAll free");
    await click(time);
    expect(onSelectRange).toHaveBeenCalledWith("2026-12-16T14:00", "2026-12-16T15:00");
    expect(document.querySelector<HTMLElement>(".overflow-y-auto")!.scrollTop).toBe(13 * HOUR_PX);
    vi.restoreAllMocks();
    availability = {};
  });
});
