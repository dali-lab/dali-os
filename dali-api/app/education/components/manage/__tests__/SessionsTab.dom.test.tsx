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
