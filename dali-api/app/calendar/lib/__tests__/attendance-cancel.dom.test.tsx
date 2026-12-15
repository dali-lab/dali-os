// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, createElement, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const confirm = vi.fn();
vi.mock("~/components/ui/dialog", () => ({ useDialog: () => ({ confirm }) }));

const { STOP_TRACKING_DESCRIPTION } = await import("~/calendar/lib/stop-tracking");
const { attendanceCancelBody, attendanceCancelCopy, useCancelAttendanceEvent } = await import(
  "~/calendar/lib/attendance-cancel"
);

const event = {
  meetingId: "m1",
  title: "Onboarding check-in",
  recurring: false,
  occurrenceStart: "2026-01-12T15:00:00.000Z",
};

let container: HTMLDivElement;
let root: Root | undefined;
const submit = vi.fn();
let cancel: (opts?: { stopTracking?: boolean }) => Promise<void>;

function Harness({ e }: { e: typeof event }) {
  cancel = useCancelAttendanceEvent(e, { submit } as never);
  return null;
}

async function run(e = event, opts?: { stopTracking?: boolean }) {
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
  act(() => root!.render(createElement(Harness, { e })));
  await act(async () => cancel(opts));
}

const show = (node: ReactNode) => {
  const holder = document.createElement("div");
  const r = createRoot(holder);
  act(() => r.render(node));
  const out = holder.textContent ?? "";
  act(() => r.unmount());
  return out;
};

beforeEach(() => {
  confirm.mockReset().mockResolvedValue(true);
  submit.mockReset();
  vi.stubGlobal(
    "fetch",
    vi.fn(async () => ({ ok: true, json: async () => ({ notes: { count: 6, path: "General › Meetings" } }) })),
  );
});
afterEach(() => {
  if (!root) return;
  act(() => root!.unmount());
  container.remove();
  root = undefined;
  vi.unstubAllGlobals();
});

describe("attendanceCancelCopy", () => {
  it("keeps the whole-event wording for a one-off", () => {
    expect(attendanceCancelCopy({ title: "Sync", recurring: false })).toEqual({
      title: "Cancel this event?",
      description: '"Sync" will be removed for everyone invited, and disappears from Attendance. This can\'t be undone.',
      confirmLabel: "Cancel event",
      cancelLabel: "Keep event",
    });
  });

  it("says only this date goes for a repeating meeting", () => {
    expect(attendanceCancelCopy({ title: "Sync", recurring: true })).toMatchObject({
      title: "Cancel this date?",
      description: 'Only this date of "Sync" is cancelled. The other dates stay. This can\'t be undone.',
      confirmLabel: "Cancel this date",
    });
  });
});

describe("attendanceCancelBody", () => {
  it("sends no scope for a one-off and the occurrence for a repeating meeting", () => {
    expect(attendanceCancelBody({ recurring: false, occurrenceStart: "x" })).toBeNull();
    expect(attendanceCancelBody({ recurring: true, occurrenceStart: "x" })).toEqual({
      scope: "this",
      occurrenceStart: "x",
    });
  });
});

describe("stopping tracking from the cancel hook", () => {
  it("asks with the popover's Stop tracking copy, skips the notes lookup and posts the stop flag", async () => {
    await run({ ...event, recurring: true }, { stopTracking: true });
    expect(fetch).not.toHaveBeenCalled();
    expect(confirm.mock.calls[0]![0]).toMatchObject({
      title: 'Stop tracking "Onboarding check-in"?',
      description: STOP_TRACKING_DESCRIPTION,
      confirmLabel: "Stop tracking",
    });
    expect(submit).toHaveBeenCalledWith(
      { stopTracking: true },
      { method: "post", action: "/api/scheduled-meetings/m1/cancel", encType: "application/json" },
    );
  });

  it("builds the stop body whatever the repeat", () => {
    expect(attendanceCancelBody({ recurring: false, occurrenceStart: "x", stopTracking: true })).toEqual({ stopTracking: true });
  });
});

describe("useCancelAttendanceEvent", () => {
  it("cancels the whole one-off after the question, with where the notes stay", async () => {
    await run();
    expect(fetch).toHaveBeenCalledWith("/api/scheduled-meetings/m1/notes", { credentials: "include" });
    expect(show(confirm.mock.calls[0]![0].description)).toContain(
      "The 6 pages of notes stay in General › Meetings, open to the same people.",
    );
    expect(submit).toHaveBeenCalledWith(null, { method: "post", action: "/api/scheduled-meetings/m1/cancel" });
  });

  it("cancels only this occurrence of a repeating meeting", async () => {
    await run({ ...event, recurring: true });
    expect(submit).toHaveBeenCalledWith(
      { scope: "this", occurrenceStart: "2026-01-12T15:00:00.000Z" },
      { method: "post", action: "/api/scheduled-meetings/m1/cancel", encType: "application/json" },
    );
  });

  it("asks with the plain sentence when there are no notes", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => ({ ok: true, json: async () => ({ notes: null }) })));
    await run();
    expect(typeof confirm.mock.calls[0]![0].description).toBe("string");
  });

  it("still asks when the notes could not be read", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => ({ ok: false })));
    await run();
    expect(confirm).toHaveBeenCalledTimes(1);
    expect(submit).toHaveBeenCalled();
  });

  it("cancels nothing when the question is declined", async () => {
    confirm.mockResolvedValue(false);
    await run();
    expect(submit).not.toHaveBeenCalled();
  });
});
