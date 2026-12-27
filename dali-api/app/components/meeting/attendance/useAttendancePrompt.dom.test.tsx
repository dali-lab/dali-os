// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { promptDismissKey, useAttendancePrompt, type AttendancePromptState } from "./useAttendancePrompt";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const START = "2026-12-18T20:00:00.000Z";
const startMs = new Date(START).getTime();

const payload = (over: Record<string, unknown> = {}) => ({
  serverNow: new Date(startMs + 60_000).toISOString(),
  rank: "organizer",
  askAt: new Date(startMs + 5 * 60_000).toISOString(),
  canScan: false,
  claim: "none",
  panel: { endIso: new Date(startMs + 60 * 60_000).toISOString(), rows: [] },
  ...over,
});

class FakeEventSource {
  static last: FakeEventSource | null = null;
  listeners = new Map<string, () => void>();
  closed = false;
  constructor(public url: string) {
    FakeEventSource.last = this;
  }
  addEventListener(name: string, fn: () => void) {
    this.listeners.set(name, fn);
  }
  close() {
    this.closed = true;
  }
}

let container: HTMLDivElement;
let root: Root;
let state: AttendancePromptState;
let fetchMock: ReturnType<typeof vi.fn>;
let claimReply: Record<string, unknown>;
let getReply: Record<string, unknown>;

function Probe({ enabled = true }: { enabled?: boolean }) {
  state = useAttendancePrompt({ meetingId: "m1", occurrenceStart: START, enabled, now: () => Date.now() });
  return null;
}

async function mount(enabled = true) {
  await act(async () => root.render(<Probe enabled={enabled} />));
}

async function advance(ms: number) {
  await act(async () => {
    await vi.advanceTimersByTimeAsync(ms);
  });
}

const calls = () => fetchMock.mock.calls.map(([url, init]) => `${(init as RequestInit | undefined)?.method ?? "GET"} ${url}`);

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "Date"] });
  vi.setSystemTime(startMs + 60_000);
  window.localStorage.clear();
  claimReply = { claimed: true };
  getReply = payload();
  fetchMock = vi.fn(async (_url: string, init?: RequestInit) =>
    new Response(JSON.stringify(init?.method === "POST" ? claimReply : getReply), { status: 200 }),
  );
  vi.stubGlobal("fetch", fetchMock);
  vi.stubGlobal("EventSource", FakeEventSource);
  FakeEventSource.last = null;
  container = document.createElement("div");
  root = createRoot(container);
});

afterEach(() => {
  act(() => root.unmount());
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

describe("useAttendancePrompt", () => {
  it("claims at the viewer's turn and opens when the claim is won", async () => {
    await mount();
    expect(calls()).toEqual(["GET /api/scheduled-meetings/m1/attendance-prompt?occurrence=2026-12-18T20%3A00%3A00.000Z"]);
    expect(state.open).toBe(false);
    await advance(4 * 60_000 - 1);
    expect(calls()).toHaveLength(1);
    await advance(1);
    expect(calls()[1]).toBe("POST /api/scheduled-meetings/m1/attendance-prompt");
    expect(JSON.parse(fetchMock.mock.calls[1]![1].body)).toEqual({ occurrence: START });
    expect(state.open).toBe(true);
    expect(FakeEventSource.last?.url).toBe("/api/scheduled-meetings/m1/attendance-stream");
  });

  it("stays closed when someone else already has it", async () => {
    claimReply = { claimed: false, reason: "taken" };
    await mount();
    await advance(5 * 60_000);
    expect(state.open).toBe(false);
    expect(FakeEventSource.last).toBeNull();
  });

  it("corrects for a clock that runs ahead of the server", async () => {
    getReply = payload({ serverNow: new Date(startMs).toISOString() });
    await mount();
    await advance(5 * 60_000 - 1);
    expect(calls()).toHaveLength(1);
    await advance(1);
    expect(calls()[1]).toBe("POST /api/scheduled-meetings/m1/attendance-prompt");
  });

  it("retries at the time the server gives when it was too early", async () => {
    claimReply = { claimed: false, reason: "too_early", askAt: new Date(startMs + 5 * 60_000 + 3_000).toISOString() };
    await mount();
    await advance(4 * 60_000);
    claimReply = { claimed: true };
    await advance(3_000);
    expect(calls().filter((c) => c.startsWith("POST"))).toHaveLength(2);
    expect(state.open).toBe(true);
  });

  it("reopens for the person who already claimed it, e.g. after a reload", async () => {
    getReply = payload({ claim: "mine" });
    await mount();
    expect(state.open).toBe(true);
    expect(calls().some((c) => c.startsWith("POST"))).toBe(false);
  });

  it("doesn't come back after Done", async () => {
    getReply = payload({ claim: "mine" });
    await mount();
    await act(async () => state.close());
    expect(state.open).toBe(false);
    expect(window.localStorage.getItem(promptDismissKey("m1", START))).toBe("1");
    await act(async () => root.render(<Probe enabled={false} />));
    fetchMock.mockClear();
    await mount();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("does nothing when disabled, after the meeting, or for a sitting far from now", async () => {
    await mount(false);
    expect(fetchMock).not.toHaveBeenCalled();

    getReply = payload({ serverNow: new Date(startMs + 61 * 60_000).toISOString() });
    vi.setSystemTime(startMs + 61 * 60_000);
    await mount(true);
    await advance(10 * 60_000);
    expect(calls().some((c) => c.startsWith("POST"))).toBe(false);
  });

  it("refetches when the stream reports a change while open", async () => {
    getReply = payload({ claim: "mine" });
    await mount();
    fetchMock.mockClear();
    await act(async () => FakeEventSource.last!.listeners.get("change")!());
    await advance(300);
    expect(calls()).toEqual(["GET /api/scheduled-meetings/m1/attendance-prompt?occurrence=2026-12-18T20%3A00%3A00.000Z"]);
  });
});
