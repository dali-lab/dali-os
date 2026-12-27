// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { DialogProvider } from "~/components/ui/dialog";
import { ToastProvider } from "~/components/ui/toast";
import { AttendancePanel } from "./AttendancePanel";
import { useMeetingAttendance } from "./useMeetingAttendance";
import type { AttendancePanelData, PanelRow } from "./types";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const START = "2026-12-17T20:00:00.000Z";
const END = "2026-12-17T21:00:00.000Z";

function row(userId: string, name: string, over: Partial<PanelRow> = {}): PanelRow {
  return {
    userId,
    name,
    photoUrl: null,
    optional: false,
    status: null,
    late: false,
    reason: null,
    source: null,
    markedByUserId: null,
    markedByName: null,
    markedAfterMeeting: false,
    checkedInAt: null,
    arrivedAt: null,
    markedAt: null,
    lastChange: null,
    before: null,
    ...over,
  };
}

function data(over: Partial<AttendancePanelData> = {}): AttendancePanelData {
  return {
    meetingId: "m1",
    meetingTitle: "Design sync",
    occurrenceStart: START,
    startIso: START,
    endIso: END,
    viewerId: "ada",
    selfCheckIn: false,
    canMark: true,
    canSeeTimes: true,
    isCoreOrAdmin: false,
    isOrganizer: true,
    canChangeNow: true,
    changeWindowEndsAt: "2026-12-24T21:00:00.000Z",
    rows: [
      row("ada", "Ada Lin", { status: "Here", source: "Marker", markedByUserId: "ada", markedByName: "Ada Lin" }),
      row("ava", "Ava Brooks", { status: "Here", late: true, source: "SelfCheckIn", checkedInAt: "2026-12-17T20:19:00.000Z", arrivedAt: "2026-12-17T20:19:00.000Z" }),
      row("noah", "Noah Kim", { status: "Absent", source: "Marker" }),
      row("leo", "Leo Tran", { status: "Excused", reason: "At a conference", source: "Marker" }),
      row("riley", "Riley Park"),
      row("noor", "Noor Bakr", { optional: true }),
    ],
    optionalUserIds: ["noor"],
    pendingRequests: [{ id: "q1", userId: "priya", name: "Priya Nair", reason: "Exam at 3." }],
    names: { ada: "Ada Lin", ava: "Ava Brooks", noah: "Noah Kim", leo: "Leo Tran", riley: "Riley Park", sam: "Sam Ortiz" },
    ...over,
  };
}

function Harness({ d, now }: { d: AttendancePanelData; now: Date }) {
  const att = useMeetingAttendance(d, { now: () => now });
  return createElement("div", null, createElement(AttendancePanel, { data: d, att }), att.modal);
}

let container: HTMLDivElement;
let root: Root;
let fetchMock: ReturnType<typeof vi.fn>;

async function mount(d: AttendancePanelData, now = new Date("2026-12-17T20:05:00.000Z")) {
  vi.spyOn(Date, "now").mockReturnValue(now.getTime());
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
  await act(async () => {
    root.render(createElement(ToastProvider, null, createElement(DialogProvider, null, createElement(Harness, { d, now }))));
  });
}

function respond(status: number, body: unknown) {
  fetchMock = vi.fn(async () => ({ ok: status < 300, status, json: async () => body }));
  vi.stubGlobal("fetch", fetchMock);
}

const okRow = (over: Record<string, unknown>) => ({
  attendance: {
    status: "Here",
    late: false,
    absenceNote: null,
    source: "Marker",
    markedByUserId: "ada",
    markedAt: null,
    checkedInAt: null,
    arrivedAt: null,
    ...over,
  },
});

const sentBody = (i = 0) => JSON.parse((fetchMock.mock.calls[i] as [string, RequestInit])[1].body as string);

async function click(el: Element | null | undefined) {
  if (!el) throw new Error("element not found");
  await act(async () => (el as HTMLElement).click());
}

const byText = (text: string, scope: ParentNode = document.body) =>
  [...scope.querySelectorAll<HTMLElement>("button, [role=menuitem], [role=menuitemcheckbox], [role=radio]")].find(
    (b) => b.textContent?.trim() === text || b.textContent?.trim().startsWith(text),
  );

async function openMenu(name: string) {
  await click(container.querySelector(`[aria-label="Change attendance for ${name}"]`));
}

afterEach(() => {
  act(() => root.unmount());
  container.remove();
  document.body.innerHTML = "";
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  vi.useRealTimers();
});

describe("AttendancePanel", () => {
  it("shows the count, the sections with reasons, Late, Optional and the times rule", async () => {
    await mount(data());
    const text = container.textContent!;
    expect(text).toContain("2 of 4 here");
    expect(container.querySelector("[data-testid=attendance-summary-line]")!.textContent).toBe(
      "1 can’t make it · 1 excused · 1 absent · 1 not marked · 1 late",
    );
    for (const s of ["Can’t make it · 1", "Excused · 1", "Absent · 1", "Here · 2", "Not marked · 1", "Optional · 1"]) {
      expect(text).toContain(s);
    }
    expect(text).toContain("“Exam at 3.”");
    expect(text).toContain("“At a conference”");
    expect(text).toContain("No reason given");
    expect(text).toContain("Late");
    expect(text).toContain("Not counted");
    expect(text).toContain("Only the organizer, project mentors and Core see other people’s times.");
  });

  it("shows Not marked as avatar rows, and a Can’t make it row with an avatar, for someone who can’t change", async () => {
    await mount(data({ viewerId: "ava", canMark: false, canSeeTimes: false, isOrganizer: false, canChangeNow: false }));
    const notMarked = container.querySelector("section[aria-label='Not marked']")!;
    expect(notMarked.querySelectorAll("[data-testid=attendance-row]")).toHaveLength(1);
    expect(notMarked.textContent).toContain("Riley Park");
    const request = container.querySelector("[data-testid=attendance-request-row]")!;
    expect(request.textContent).toContain("PPriya Nair");
    expect(request.textContent).toContain("Priya Nair");
  });

  it("only opens the hover card from the name itself, not the rest of the row", async () => {
    await mount(data());
    const name = container.querySelector<HTMLElement>("[data-testid=attendance-name]")!;
    expect(name.className).toContain("inline-block");
    expect(name.className.split(" ")).not.toContain("block");
  });

  it("gives an attendee no menus, their own time, and the unmarked as a plain list", async () => {
    const d = data({
      viewerId: "ava",
      canMark: false,
      canSeeTimes: false,
      isOrganizer: false,
      canChangeNow: false,
    });
    await mount(d);
    expect(container.querySelector('[aria-label^="Change attendance"]')).toBeNull();
    expect(container.textContent).toContain("Ava Brooks (you)");
    expect(container.textContent).toContain("You checked in at 3:19 PM");
    expect(container.textContent).toContain("Riley Park");
    expect(container.textContent).not.toContain("Changes closed");
  });

  it("after 7 days drops the menus for a marker, says Core can still change it, and keeps the hover card", async () => {
    const d = data({ canChangeNow: false });
    await mount(d);
    expect(container.querySelector('[aria-label^="Change attendance"]')).toBeNull();
    expect(container.textContent).toContain("Changes closed Dec 24. Core can still change this.");
    const name = [...container.querySelectorAll<HTMLElement>("[tabindex='0']")].find((e) => e.textContent === "Ava Brooks")!;
    await act(async () => name.focus());
    const card = document.body.querySelector("[data-testid=attendance-hover-card]")!;
    expect(card.textContent).toContain("Here, late · arrived 3:19 PM");
    expect(card.textContent).toContain("Checked in 3:19 PM, 19 min after the start");
  });

  it("lists people marked absent at close with Change, and Change needs a reason", async () => {
    const d = data({
      selfCheckIn: true,
      rows: [row("maya", "Maya Chen", { status: "Absent", source: "System" })],
      optionalUserIds: [],
      pendingRequests: [],
    });
    respond(200, okRow({ status: "Here" }));
    vi.useFakeTimers({ toFake: ["Date"], now: new Date("2026-12-18T15:00:00.000Z") });
    await mount(d, new Date("2026-12-18T15:00:00.000Z"));
    expect(container.textContent).toContain("Marked absent at close · 1");
    await click(container.querySelector('[aria-label="Change Maya Chen"]'));
    expect(document.body.textContent).toContain("You can change this until Dec 24, 4:00 PM.");
    await click(byText("Save"));
    expect(document.body.textContent).toContain("Add a reason.");
    expect(fetchMock).not.toHaveBeenCalled();

    const area = document.body.querySelector<HTMLTextAreaElement>("[data-testid=change-form] textarea")!;
    await act(async () => {
      const set = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")!.set!;
      set.call(area, "Phone died at the door.");
      area.dispatchEvent(new Event("input", { bubbles: true }));
    });
    await click(byText("Save"));
    expect(sentBody()).toEqual({
      userId: "maya",
      occurrenceStart: START,
      status: "here",
      late: false,
      reason: "Phone died at the door.",
      expectedStatus: "absent",
    });
    expect(container.textContent).toContain("Here · 1");
  });
});

describe("marking from the status menu", () => {
  it("asks before marking absent someone who checked in", async () => {
    respond(200, okRow({ status: "Absent" }));
    await mount(data());
    await openMenu("Ava Brooks");
    await click(byText("Absent"));
    expect(document.body.textContent).toContain("Mark Ava absent?");
    expect(document.body.textContent).toContain("Ava already checked in. Their check-in stays in the history either way.");
    expect(fetchMock).not.toHaveBeenCalled();
    await click(byText("Mark absent"));
    expect(sentBody()).toMatchObject({ userId: "ava", status: "absent", expectedStatus: "here" });
  });

  it("shows who got there first when the row changed underneath", async () => {
    respond(409, {
      error: "conflict",
      current: { status: "Here", late: false, absenceNote: null, source: "Marker", markedByUserId: "sam" },
    });
    await mount(data());
    await openMenu("Riley Park");
    await click(byText("Excused"));
    expect(sentBody()).toMatchObject({ status: "excused", expectedStatus: null });
    expect(document.body.textContent).toContain("Riley Park was just marked Here by Sam Ortiz.");
    expect(container.textContent).toContain("Here · 3");
  });

  it("says the change window closed when the server refuses", async () => {
    respond(403, { error: "change_window_closed", endsAt: "2026-12-24T21:00:00.000Z" });
    await mount(data());
    await openMenu("Riley Park");
    await click(byText("Absent"));
    expect(document.body.textContent).toContain("Changes closed Dec 24. Core can still change this.");
    expect(container.textContent).toContain("Not marked · 1");
  });

  it("defaults a first Here after 10 min to late, and one tap switches it back", async () => {
    respond(200, okRow({ late: true }));
    await mount(data(), new Date("2026-12-17T20:12:00.000Z"));
    await openMenu("Riley Park");
    await click(byText("Here"));
    expect(sentBody()).toMatchObject({ userId: "riley", status: "here", late: true, expectedStatus: null });
    expect(document.body.textContent).toContain("Riley P. marked here, late. It’s 12 min after the start.");
    respond(200, okRow({ late: false }));
    await click(byText("They were on time"));
    expect(sentBody()).toMatchObject({ userId: "riley", late: false, expectedStatus: "here" });
  });

  it("marks on time with no toast before the cutoff", async () => {
    respond(200, okRow({}));
    await mount(data(), new Date("2026-12-17T20:05:00.000Z"));
    await openMenu("Riley Park");
    await click(byText("Here"));
    expect(sentBody()).toMatchObject({ status: "here", late: false });
    expect(document.body.textContent).not.toContain("marked here, late");
  });

  it("after the meeting asks on time or late, and late sends an arrival time", async () => {
    respond(200, okRow({ late: true }));
    await mount(data(), new Date("2026-12-18T10:00:00.000Z"));
    await openMenu("Riley Park");
    await click(byText("Here"));
    expect(fetchMock).not.toHaveBeenCalled();
    expect(document.body.textContent).toContain("Mark Riley P. here");
    expect(document.body.textContent).toContain("Design sync ended at 4:00 PM. Did they arrive on time?");
    expect(byText("Mark here")?.hasAttribute("disabled")).toBe(true);
    await click(byText("Late"));
    await click(byText("Mark here"));
    const body = sentBody();
    expect(body).toMatchObject({ userId: "riley", status: "here", late: true, expectedStatus: null });
    expect(typeof body.arrivedAt).toBe("string");
  });

  it("saves a reason as the row's note without comparing statuses", async () => {
    respond(200, okRow({ status: "Absent", absenceNote: "Flu" }));
    await mount(data());
    await openMenu("Noah Kim");
    await click(byText("Add reason"));
    const area = document.body.querySelector<HTMLTextAreaElement>("[role=dialog] textarea, [role=alertdialog] textarea")!;
    await act(async () => {
      const set = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")!.set!;
      set.call(area, "Flu");
      area.dispatchEvent(new Event("input", { bubbles: true }));
    });
    await click(byText("Save"));
    expect(sentBody()).toEqual({ userId: "noah", occurrenceStart: START, note: "Flu" });
    expect(container.textContent).toContain("“Flu”");
  });
});
