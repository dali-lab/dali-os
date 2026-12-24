// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { createRoutesStub } from "react-router";
import { ToastProvider } from "~/components/ui/toast";
import { DialogProvider } from "~/components/ui/dialog";
import { SessionsTab } from "../SessionsTab";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const session = (id: string, sequence: number, startIso: string, endIso: string, title: string | null) => ({
  id,
  sequence,
  title,
  datetime: new Date(startIso),
  endsAt: new Date(endIso),
  location: "Sudikoff 007",
  notes: null,
  recordingUrl: null,
  journeyModuleIds: [],
});

const makeData = (sessions: unknown[], extra: Record<string, unknown> = {}) =>
  ({
    offering: { id: "off1", type: "Course", sessions },
    materials: [],
    offeringFiles: [],
    assignments: [],
    attendanceMatrix: { students: [], sessions: [] },
    journey: null,
    journeyActivity: null,
    repeatTerms: [],
    emsBookings: {},
    emsReminders: [],
    isCore: false,
    ...extra,
  }) as never;

const twoSessions = [
  session("s1", 1, "2027-01-13T23:30:00Z", "2027-01-14T01:00:00Z", "Kickoff"),
  session("s2", 2, "2027-01-20T23:30:00Z", "2027-01-21T01:00:00Z", null),
];

let container: HTMLDivElement;
let root: Root;

const actionCalls: Record<string, FormDataEntryValue>[] = [];

async function mount(data: never) {
  const Stub = createRoutesStub([
    {
      path: "/",
      Component: () => <SessionsTab data={data} />,
      loader: () => null,
      action: async ({ request }) => {
        actionCalls.push(Object.fromEntries(await request.formData()));
        return { ok: true };
      },
    },
  ]);
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
  await act(async () =>
    root.render(
      createElement(ToastProvider, null, createElement(DialogProvider, null, createElement(Stub, { initialEntries: ["/"] }))),
    ),
  );
  await act(async () => {});
}

const buttons = () => Array.from(document.body.querySelectorAll<HTMLButtonElement>("button"));
const buttonByText = (re: RegExp) => buttons().find((b) => re.test(b.textContent ?? ""));
const hidden = (name: string) => document.body.querySelector<HTMLInputElement>(`input[type="hidden"][name="${name}"]`)?.value;
const click = (el: Element | undefined | null) => act(async () => (el as HTMLElement).click());

beforeEach(() => {
  actionCalls.length = 0;
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2027-01-05T15:00:00Z"));
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
  document.body.innerHTML = "";
  vi.useRealTimers();
});

describe("SessionsTab calendar", () => {
  it("opens on the month of the next session and shows each session with its ET time", async () => {
    await mount(makeData(twoSessions));
    expect(document.body.textContent).toContain("January 2027");
    const kickoff = buttonByText(/1\. Kickoff/);
    expect(kickoff?.textContent).toContain("6:30 PM to 8:00 PM");
    expect(buttonByText(/Session 2/)).toBeTruthy();
  });

  it("moves between months with the arrows", async () => {
    await mount(makeData(twoSessions));
    await click(document.body.querySelector('[aria-label="Next month"]'));
    expect(document.body.textContent).toContain("February 2027");
    await click(document.body.querySelector('[aria-label="Previous month"]'));
    await click(document.body.querySelector('[aria-label="Previous month"]'));
    expect(document.body.textContent).toContain("December 2026");
  });

  it("clicking an empty day opens a new session on that day with the last session's time and place", async () => {
    await mount(makeData(twoSessions));
    await click(document.body.querySelector('[aria-label="Add a session on 2027-01-27"]'));
    expect(document.body.textContent).toContain("New session");
    expect(hidden("intent")).toBe("add-session");
    expect(hidden("datetime")).toBe("2027-01-27T18:30");
    expect(hidden("endsAt")).toBe("2027-01-27T20:00");
    expect(document.body.querySelector<HTMLInputElement>('input[name="location"]')?.value).toBe("Sudikoff 007");
    expect(hidden("recurrence")).toBeUndefined();
  });

  it("Add session defaults to a week after the last session", async () => {
    await mount(makeData(twoSessions));
    await click(buttonByText(/^Add session$/));
    expect(hidden("datetime")).toBe("2027-01-27T18:30");
  });

  it("clicking a session opens it for editing with a delete option", async () => {
    await mount(makeData(twoSessions));
    await click(buttonByText(/1\. Kickoff/));
    expect(hidden("intent")).toBe("update-session");
    expect(document.body.querySelector<HTMLInputElement>('input[type="hidden"][name="sessionId"]')?.value).toBe("s1");
    expect(document.body.querySelector<HTMLInputElement>('input[name="title"]')?.value).toBe("Kickoff");
    expect(hidden("datetime")).toBe("2027-01-13T18:30");
    expect(buttonByText(/^Delete$/)).toBeTruthy();
    expect(buttonByText(/^Save$/)).toBeTruthy();
    expect(document.body.textContent).toContain("Take attendance");
  });

  it("with no sessions, a new session defaults to today at 6 PM for an hour", async () => {
    await mount(makeData([]));
    expect(document.body.textContent).toContain("No sessions yet.");
    await click(buttonByText(/^Add session$/));
    expect(hidden("datetime")).toBe("2027-01-05T18:00");
    expect(hidden("endsAt")).toBe("2027-01-05T19:00");
  });

  it("the list view shows every session with an edit button", async () => {
    await mount(makeData(twoSessions));
    await click(buttons().find((b) => b.textContent === "List"));
    expect(document.body.textContent).toContain("2 sessions");
    expect(buttons().filter((b) => b.textContent === "Edit")).toHaveLength(2);
  });
});

describe("SessionsTab EMS room tag", () => {
  const booking = (approvalStatus: string) => ({
    s1: {
      id: "b1",
      emsReservationId: 619612,
      summaryUrl: "https://dartmouth.emscloudservice.com/web/ReservationSummary.aspx?data=x",
      roomName: "ECSC B12",
      approvalStatus,
    },
  });
  const showList = () => click(buttons().find((b) => b.textContent === "List"));

  it.each([
    ["Confirmed", "Room booked"],
    ["Pending", "Room needs approval"],
    ["Denied", "Room denied"],
  ])("shows %s as %s with a link to the reservation, only on the booked session", async (status, label) => {
    await mount(makeData(twoSessions, { emsBookings: booking(status) }));
    await showList();
    expect(document.body.textContent?.match(new RegExp(label, "g"))).toHaveLength(1);
    const link = document.body.querySelector<HTMLAnchorElement>('a[href*="ReservationSummary"]');
    expect(link?.textContent).toBe("EMS #619612");
  });

  it("is read only for an instructor who isn't Core", async () => {
    await mount(makeData(twoSessions, { emsBookings: booking("Pending") }));
    await showList();
    expect(buttonByText(/Room needs approval/)).toBeUndefined();
  });

  it("lets Core change the status", async () => {
    await mount(makeData(twoSessions, { emsBookings: booking("Pending"), isCore: true }));
    await showList();
    await click(buttonByText(/Room needs approval/));
    const item = Array.from(document.body.querySelectorAll<HTMLElement>('[role="menuitemcheckbox"]')).find(
      (el) => el.textContent === "Room booked",
    );
    await click(item);
    await act(async () => {});
    expect(actionCalls).toEqual([{ intent: "set-ems-approval", bookingId: "b1", status: "Confirmed" }]);
  });

  it("lets Core remove a booking after confirming", async () => {
    await mount(makeData(twoSessions, { emsBookings: booking("Confirmed"), isCore: true }));
    await showList();
    await click(buttonByText(/Room booked/));
    await click(Array.from(document.body.querySelectorAll<HTMLElement>('[role="menuitem"]')).find((el) => el.textContent === "Remove booking"));
    expect(document.body.textContent).toContain("from DALI OS only");
    expect(actionCalls).toEqual([]);
    await click(buttons().filter((b) => b.textContent === "Remove booking").at(-1));
    await act(async () => {});
    expect(actionCalls).toEqual([{ intent: "remove-ems-booking", bookingId: "b1" }]);
  });

  it("keeps the booking when the confirm is cancelled", async () => {
    await mount(makeData(twoSessions, { emsBookings: booking("Confirmed"), isCore: true }));
    await showList();
    await click(buttonByText(/Room booked/));
    await click(Array.from(document.body.querySelectorAll<HTMLElement>('[role="menuitem"]')).find((el) => el.textContent === "Remove booking"));
    await click(buttons().find((b) => b.textContent === "Cancel"));
    await act(async () => {});
    expect(actionCalls).toEqual([]);
  });
});

describe("SessionsTab room bookings", () => {
  const booked = (approvalStatus: string) => (id: string) => ({
    id: `b-${id}`,
    emsReservationId: 77,
    summaryUrl: "https://dartmouth.emscloudservice.com/web/ReservationSummary.aspx?data=x",
    roomName: "ECSC B12",
    approvalStatus,
  });
  const roomsButton = () => buttonByText(/^Room bookings/);
  const bookLink = () =>
    Array.from(document.body.querySelectorAll<HTMLAnchorElement>("a")).find((a) => a.textContent === "Book rooms in EMS");
  const dialog = () => document.body.querySelector('[role="dialog"]');

  it("shows the pending count on the button", async () => {
    await mount(makeData(twoSessions, { emsBookings: { s1: booked("Pending")("s1") } }));
    expect(roomsButton()?.textContent).toContain("1 pending");
  });

  it("has no pending count when nothing waits for approval", async () => {
    await mount(makeData(twoSessions, { emsBookings: { s1: booked("Confirmed")("s1") } }));
    expect(roomsButton()?.textContent).toBe("Room bookings");
  });

  it("is hidden when the offering has no sessions", async () => {
    await mount(makeData([]));
    expect(roomsButton()).toBeUndefined();
  });

  it("lists every session with its room, status and EMS link", async () => {
    await mount(makeData(twoSessions, { isCore: true, emsBookings: { s1: booked("Pending")("s1") } }));
    await click(roomsButton());
    const text = dialog()?.textContent ?? "";
    expect(text).toContain("1 needs approval · 1 upcoming without a room");
    expect(text).toContain("1. Kickoff");
    expect(text).toContain("ECSC B12");
    expect(text).toContain("Room needs approval");
    expect(text).toContain("Session 2");
    expect(text).toContain("No room");
    expect(dialog()?.querySelector('a[href*="ReservationSummary"]')?.textContent).toBe("EMS #77");
  });

  it("lets Core change a status from the pop-up", async () => {
    await mount(makeData(twoSessions, { isCore: true, emsBookings: { s1: booked("Pending")("s1") } }));
    await click(roomsButton());
    await click(buttonByText(/Room needs approval/));
    await click(Array.from(document.body.querySelectorAll<HTMLElement>('[role="menuitemcheckbox"]')).find((el) => el.textContent === "Room booked"));
    await act(async () => {});
    expect(actionCalls).toEqual([{ intent: "set-ems-approval", bookingId: "b-s1", status: "Confirmed" }]);
  });

  it("links Core to the EMS reservation page while a session needs a room", async () => {
    await mount(makeData(twoSessions, { isCore: true, emsBookings: { s1: booked("Confirmed")("s1") } }));
    await click(roomsButton());
    expect(bookLink()?.getAttribute("href")).toBe("https://dartmouth.emscloudservice.com/web/RoomRequest.aspx");
    expect(bookLink()?.getAttribute("target")).toBe("_blank");
  });

  it("links Core to the extension's install instructions", async () => {
    await mount(makeData(twoSessions, { isCore: true }));
    await click(roomsButton());
    const link = Array.from(dialog()?.querySelectorAll("a") ?? []).find((a) => a.textContent === "How to install it");
    expect(link?.getAttribute("href")).toBe("/help/articles/ems-booking-extension");
  });

  it("is read only for instructors who aren't Core", async () => {
    await mount(makeData(twoSessions, { emsBookings: { s1: booked("Pending")("s1") } }));
    await click(roomsButton());
    expect(bookLink()).toBeUndefined();
    expect(dialog()?.textContent).not.toContain("How to install it");
    expect(buttonByText(/Room needs approval/)).toBeUndefined();
    expect(dialog()?.textContent).toContain("Room needs approval");
  });

  it("drops the booking link when every upcoming session has a room, counting denied as none", async () => {
    const b = booked("Pending");
    await mount(makeData(twoSessions, { isCore: true, emsBookings: { s1: b("s1"), s2: b("s2") } }));
    await click(roomsButton());
    expect(bookLink()).toBeUndefined();
    act(() => root.unmount());
    container.remove();
    await mount(makeData(twoSessions, { isCore: true, emsBookings: { s1: booked("Confirmed")("s1"), s2: booked("Denied")("s2") } }));
    await click(roomsButton());
    expect(bookLink()).toBeDefined();
  });

  it("marks past sessions without a room as Past and doesn't offer booking", async () => {
    vi.setSystemTime(new Date("2027-02-01T15:00:00Z"));
    await mount(makeData(twoSessions, { isCore: true }));
    await click(roomsButton());
    expect(dialog()?.textContent).toContain("Past");
    expect(dialog()?.textContent).toContain("No upcoming sessions");
    expect(bookLink()).toBeUndefined();
  });
});

describe("SessionsTab rooms to cancel", () => {
  const emsReminders = [
    {
      id: "r1",
      emsReservationId: 77,
      summaryUrl: "https://dartmouth.emscloudservice.com/web/ReservationSummary.aspx?data=x",
      roomName: "ECSC B12",
      sessionTitle: "Kickoff",
      datetime: "2027-01-13T23:30:00Z",
      endsAt: "2027-01-14T01:00:00Z",
    },
  ];
  const section = () => document.body.querySelector('[aria-label="Rooms to cancel in EMS"]');

  it("lets Core clear a reminder, even with no sessions left", async () => {
    await mount(makeData([], { isCore: true, emsReminders }));
    expect(section()?.textContent).toContain("ECSC B12 · Kickoff");
    expect(section()?.querySelector("a")?.getAttribute("href")).toContain("ReservationSummary");
    await click(buttonByText(/^Mark as cancelled$/));
    await act(async () => {});
    expect(actionCalls).toEqual([{ intent: "clear-ems-reminder", reminderId: "r1" }]);
  });

  it("is read only for instructors who aren't Core", async () => {
    await mount(makeData(twoSessions, { emsReminders }));
    expect(section()?.textContent).toContain("Ask Core to cancel them.");
    expect(buttonByText(/^Mark as cancelled$/)).toBeUndefined();
  });

  it("is hidden when there is nothing to cancel", async () => {
    await mount(makeData(twoSessions));
    expect(section()).toBeNull();
  });
});

describe("SessionsTab journey modules", () => {
  const journey = {
    id: "j1",
    title: "Product design",
    modules: [
      { id: "m1", title: "Plan this story" },
      { id: "m2", title: "Sketch it" },
    ],
  };
  const activity = {
    modules: [],
    students: [
      { applicationId: "a1", modules: { m1: { done: true } } },
      { applicationId: "a2", modules: { m1: { done: false } } },
    ],
  };
  const withJourney = (sessions: unknown[]) =>
    ({ ...(makeData(sessions) as object), journey, journeyActivity: activity }) as never;
  const linked = [
    { ...twoSessions[0]!, journeyModuleIds: ["m1"] },
    twoSessions[1]!,
  ];
  const moduleInputs = () =>
    Array.from(document.body.querySelectorAll<HTMLInputElement>('input[type="hidden"][name="journeyModuleId"]')).map(
      (i) => i.value,
    );

  it("the edit dialog shows the session's linked modules as a form field", async () => {
    await mount(withJourney(linked));
    await click(buttonByText(/1\. Kickoff/));
    expect(document.body.textContent).toContain("Journey modules");
    expect(hidden("journeyModulesField")).toBe("1");
    expect(moduleInputs()).toEqual(["m1"]);
    expect(document.body.textContent).toContain("Module 1: Plan this story");
    expect(document.body.textContent).not.toContain("Journey modules:");
  });

  it("the new session dialog offers the field with nothing linked", async () => {
    await mount(withJourney(linked));
    await click(buttonByText(/^Add session$/));
    expect(hidden("intent")).toBe("add-session");
    expect(hidden("journeyModulesField")).toBe("1");
    expect(moduleInputs()).toEqual([]);
    expect(document.body.textContent).toContain("None linked");
  });

  it("without a paired journey there is no module field", async () => {
    await mount(makeData(linked));
    await click(buttonByText(/1\. Kickoff/));
    expect(hidden("journeyModulesField")).toBeUndefined();
    expect(document.body.textContent).not.toContain("Journey modules");
  });

  it("the list view shows each session's modules with how many students finished them", async () => {
    await mount(withJourney(linked));
    await click(buttons().find((b) => b.textContent === "List"));
    expect(document.body.textContent).toContain("Journey modules:");
    expect(document.body.textContent).toContain("Plan this story1/2 done");
    expect(document.body.querySelector('[aria-label="Unlink Plan this story from this session"]')).toBeTruthy();
  });
});
