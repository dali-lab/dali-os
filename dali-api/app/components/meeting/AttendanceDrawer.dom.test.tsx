// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi, type Mock } from "vitest";
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { NO_PANEL } from "./attendance/panel-rows";
import type { MeetingAttendance } from "./attendance/useMeetingAttendance";
import type { AttendancePanelData, PanelRow } from "./attendance/types";

vi.mock("~/components/AttendeeScanner", () => ({
  AttendeeScanner: () => createElement("div", { "data-testid": "scanner" }),
}));

const { AttendanceDrawer } = await import("./AttendanceDrawer");

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const row = (userId: string, name: string, status: PanelRow["status"]): PanelRow => ({
  userId,
  name,
  photoUrl: null,
  optional: false,
  status,
  late: false,
  reason: null,
  source: status ? "Marker" : null,
  markedByUserId: null,
  markedByName: null,
  markedAfterMeeting: false,
  checkedInAt: null,
  arrivedAt: null,
  markedAt: null,
  lastChange: null,
  before: null,
});

const DATA: AttendancePanelData = {
  ...NO_PANEL,
  meetingId: "m1",
  meetingTitle: "Design sync",
  occurrenceStart: "2026-12-17T20:00:00.000Z",
  startIso: "2026-12-17T20:00:00.000Z",
  endIso: "2026-12-17T21:00:00.000Z",
  viewerId: "a",
  canMark: true,
  canChangeNow: true,
  rows: [row("b", "Bo Diddley", null), row("a", "Ada Lovelace", "Here")],
};

let container: HTMLDivElement;
let root: Root;
let onClose: Mock<() => void>;

function mount(
  over: { data?: AttendancePanelData; canScan?: boolean; checkInQrSvg?: string; renderRequest?: (q: { id: string; name: string }) => unknown } = {},
) {
  onClose = vi.fn();
  const data = over.data ?? DATA;
  const att: MeetingAttendance = {
    rows: data.rows,
    pendingIds: new Set(),
    pick: vi.fn(async () => {}),
    change: vi.fn(async () => true),
    setHere: vi.fn(),
    markScanned: vi.fn(),
    modal: null,
  };
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
  act(() =>
    root.render(
      createElement(AttendanceDrawer, {
        data,
        att,
        canScan: over.canScan,
        checkInQrSvg: over.checkInQrSvg,
        renderRequest: over.renderRequest as never,
        onClose,
      }),
    ),
  );
}
afterEach(() => {
  act(() => root.unmount());
  container.remove();
});

describe("AttendanceDrawer", () => {
  it("shows the attendance panel for the sitting", () => {
    mount();
    expect(container.textContent).toContain("1 of 2 here");
    expect(container.textContent).toContain("Here · 1");
    expect(container.textContent).toContain("Not marked · 1");
  });

  it("offers the scanner only to someone who can still change attendance, and closes", () => {
    mount({ canScan: true, data: { ...DATA, canChangeNow: false } });
    expect(container.querySelector('[aria-label="Scan passes"]')).toBeNull();
    act(() => root.unmount());
    container.remove();

    mount({ canScan: true });
    act(() => container.querySelector<HTMLButtonElement>('[aria-label="Scan passes"]')!.click());
    expect(container.querySelector("[data-testid=scanner]")).not.toBeNull();
    act(() => container.querySelector<HTMLButtonElement>('[aria-label="Close attendance"]')!.click());
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it("shows pending Can’t make it requests, through the organizer's row when given one", () => {
    const data = { ...DATA, pendingRequests: [{ id: "q1", userId: "c", name: "Cy Twombly", reason: "Exam" }] };
    mount({ data });
    expect(container.textContent).toContain("Can’t make it · 1");
    expect(container.textContent).toContain("“Exam”");
    act(() => root.unmount());
    container.remove();
    mount({ data, renderRequest: (q) => createElement("div", { "data-testid": "decide" }, `Decide ${q.name}`) });
    expect(container.querySelector("[data-testid=decide]")?.textContent).toBe("Decide Cy Twombly");
  });

  it("shows the check-in QR behind its button when provided", () => {
    mount({ checkInQrSvg: "<svg data-testid='qr'></svg>" });
    expect(container.querySelector("[data-testid=qr]")).toBeNull();
    act(() => container.querySelector<HTMLButtonElement>('[aria-label="Show check-in QR"]')!.click());
    expect(container.querySelector("[data-testid=qr]")).not.toBeNull();
  });
});
