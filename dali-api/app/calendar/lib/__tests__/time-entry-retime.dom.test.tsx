// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import type { LoaderData, TimeEntryDTO } from "~/calendar/lib/types";

vi.setSystemTime(new Date("2026-12-25T17:00:00Z"));

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const confirm = vi.fn();
const send = vi.fn();
const release = vi.fn();
const register = vi.fn((_sub: unknown) => release);

vi.mock("react-router", () => ({
  Link: "a",
  useFetcher: () => ({ state: "idle", data: undefined, submit: vi.fn(), Form: "form" }),
  useRevalidator: () => ({ revalidate: vi.fn(), state: "idle" }),
  useNavigate: () => vi.fn(),
}));
vi.mock("~/components/ui/dialog", () => ({ useDialog: () => ({ confirm }) }));
vi.mock("~/components/ui/toast", () => ({ useToast: () => ({ error: vi.fn(), success: vi.fn() }) }));
vi.mock("~/calendar/lib/background-submissions", () => ({ useSubmitBackground: () => send }));
vi.mock("~/calendar/lib/pending-submissions", () => ({
  usePendingSubmissions: () => ({ pending: [], register }),
  newPendingId: (prefix: string) => `${prefix}:1`,
}));

const { retimeFields, useRetimeTimeEntry } = await import("~/calendar/lib/time-entry-retime");
const { buildGridDays, buildLoggedTimeLayer } = await import("~/calendar/lib/layers");
const { WeekGridEvent } = await import("~/calendar/components/WeekGrid");

const WEEK = "2026-08-16T04:00:00.000Z";
const TZ = "America/New_York";
const days = buildGridDays(WEEK, 7, TZ);

const entry = (id = "t1"): TimeEntryDTO =>
  ({
    id,
    source: "Manual",
    scheduledMeetingId: null,
    occurrenceStart: null,
    sourceEventId: null,
    manualBlockId: null,
    meetingNotePageId: null,
    assignmentType: "Position",
    roleRefId: "r1",
    projectId: null,
    date: "2026-08-19",
    hours: 2,
    note: "Design",
    startTime: "2026-08-19T17:00:00.000Z",
    endTime: "2026-08-19T19:00:00.000Z",
  }) as unknown as TimeEntryDTO;

let container: HTMLDivElement;
let root: Root;
let retime: ReturnType<typeof useRetimeTimeEntry>;

function Harness() {
  retime = useRetimeTimeEntry(days, TZ);
  return null;
}

beforeEach(async () => {
  confirm.mockReset();
  send.mockReset();
  release.mockReset();
  register.mockClear();
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
  await act(async () => root.render(createElement(Harness)));
});
afterEach(() => {
  act(() => root.unmount());
  container.remove();
});

describe("retimeFields", () => {
  it("turns grid hours on a day into a partial time-entry update in the lab zone", () => {
    expect(retimeFields("t1", { year: 2026, month: 8, day: 19 }, 14, 16.5, TZ)).toEqual({
      intent: "update-time-entry",
      id: "t1",
      startTime: "2026-08-19T18:00:00.000Z",
      endTime: "2026-08-19T20:30:00.000Z",
      date: "2026-08-19",
      hours: "2.5",
    });
  });
});

describe("useRetimeTimeEntry", () => {
  it("asks before saving, naming the new day and times", async () => {
    confirm.mockResolvedValue(false);
    await act(() => retime(entry(), "2026-08-19T17:00:00.000Z", 14, 16.5));
    expect(confirm).toHaveBeenCalledWith(
      expect.objectContaining({
        title: "Change entry time?",
        description: expect.stringMatching(/^Change this entry to Wed, Aug 19, 2:00 PM to 4:30 PM\?$/),
        confirmLabel: "Change",
      }),
    );
  });

  it("holds the block at its new size while asking, then saves the update on confirm", async () => {
    let answer!: (ok: boolean) => void;
    confirm.mockReturnValue(new Promise<boolean>((r) => (answer = r)));
    let done!: Promise<void>;
    act(() => {
      done = retime(entry(), "2026-08-19T17:00:00.000Z", 14, 16.5);
    });
    expect(register).toHaveBeenCalledWith({
      id: "retime-hold:1",
      fields: expect.objectContaining({ intent: "update-time-entry", id: "t1", startTime: "2026-08-19T18:00:00.000Z" }),
    });
    expect(release).not.toHaveBeenCalled();
    await act(async () => {
      answer(true);
      await done;
    });
    expect(send).toHaveBeenCalledWith(
      "update-time-entry",
      {
        intent: "update-time-entry",
        id: "t1",
        startTime: "2026-08-19T18:00:00.000Z",
        endTime: "2026-08-19T20:30:00.000Z",
        date: "2026-08-19",
        hours: "2.5",
      },
      { id: "t1" },
    );
    expect(release).toHaveBeenCalledTimes(1);
  });

  it("saves nothing and snaps the block back on cancel", async () => {
    confirm.mockResolvedValue(false);
    await act(() => retime(entry(), "2026-08-19T17:00:00.000Z", 14, 16.5));
    expect(send).not.toHaveBeenCalled();
    expect(release).toHaveBeenCalledTimes(1);
  });

  it("moves the entry to the day column it was dropped on", async () => {
    confirm.mockResolvedValue(true);
    await act(() => retime(entry(), "2026-08-19T17:00:00.000Z", 9, 10, 5));
    expect(send.mock.calls[0]![1]).toMatchObject({
      startTime: "2026-08-21T13:00:00.000Z",
      endTime: "2026-08-21T14:00:00.000Z",
      date: "2026-08-21",
      hours: "1",
    });
  });
});

describe("time entry blocks on the grid", () => {
  const renderBlock = async (t: TimeEntryDTO) => {
    const data = { timezone: TZ, externalEvents: [], timeEntries: [t], calendarLinks: [], myRoles: [] } as unknown as LoaderData;
    const block = buildLoggedTimeLayer(data, days, { onEntryRetime: vi.fn(), onEntryClick: vi.fn() })[3]![0]!;
    await act(async () => root.render(createElement("div", null, createElement(WeekGridEvent, { e: block }))));
  };

  it("shows start and end handles on a saved entry", async () => {
    await renderBlock(entry());
    expect(container.querySelector("[aria-label='Adjust start time']")).not.toBeNull();
    expect(container.querySelector("[aria-label='Adjust end time']")).not.toBeNull();
  });

  it("shows no handles on an entry that is still saving", async () => {
    await renderBlock(entry("pending:abc"));
    expect(container.querySelector("[aria-label='Adjust start time']")).toBeNull();
    expect(container.querySelector("[aria-label='Adjust end time']")).toBeNull();
  });
});
