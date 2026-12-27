// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { RecordingDock, dockHasContent } from "./RecordingDock";
import type { UseMeetingRecording } from "./use-meeting-recording";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

function fakeRec(over: Record<string, unknown> = {}) {
  return {
    canShowRecorder: true,
    canEdit: true,
    aiEnabled: true,
    phase: "idle",
    open: false,
    drives: true,
    canStopOthers: false,
    stopStuck: false,
    captureMode: "browser",
    useDesktopApp: false,
    appUnreachable: false,
    hasTranscript: false,
    enhancedAt: null,
    enhanceBusy: false,
    insertedAt: null,
    stalePreview: false,
    pendingMarks: [],
    busy: false,
    elapsed: 0,
    recordedSeconds: 0,
    levels: { mic: 0, call: 0 },
    setOpen: vi.fn(),
    stop: vi.fn(),
    resume: vi.fn(),
    finishAndTranscribe: vi.fn(),
    stopAndTranscribe: vi.fn(),
    enhanceNow: vi.fn(),
    ...over,
  };
}

let container: HTMLDivElement;
let root: Root;
const asRec = (r: ReturnType<typeof fakeRec>) => r as unknown as UseMeetingRecording;

function mount(rec: ReturnType<typeof fakeRec>, onDismiss = vi.fn()) {
  act(() => root.render(createElement(RecordingDock, { rec: asRec(rec), onDismiss })));
  return onDismiss;
}
const byLabel = (l: string) => container.querySelector<HTMLButtonElement>(`[aria-label="${l}"]`);
const buttonText = (t: string) => [...container.querySelectorAll("button")].find((b) => b.textContent?.includes(t));
const enhanceWrapper = () => buttonText("Enhance")?.closest("span[class*='grid']") as HTMLElement | undefined;

beforeEach(() => {
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
});
afterEach(() => {
  act(() => root.unmount());
  container.remove();
  vi.useRealTimers();
});

describe("dockHasContent", () => {
  it("is for recorders who can record, and for anyone once there is a transcript", () => {
    expect(dockHasContent(null)).toBe(false);
    expect(dockHasContent(asRec(fakeRec({ canShowRecorder: false })))).toBe(false);
    expect(dockHasContent(asRec(fakeRec({ canEdit: false })))).toBe(false);
    expect(dockHasContent(asRec(fakeRec({ canEdit: false, hasTranscript: true })))).toBe(true);
    expect(dockHasContent(asRec(fakeRec()))).toBe(true);
  });
});

describe("RecordingDock", () => {
  it("starts as Start recording, which opens the start sheet, with no timer or stop", () => {
    const rec = fakeRec();
    mount(rec);
    act(() => buttonText("Start recording")!.click());
    expect(rec.setOpen).toHaveBeenCalledWith(true);
    expect(container.querySelector("[data-testid=dock-timer]")).toBeNull();
    expect(byLabel("Stop recording")).toBeNull();
  });

  it("shows the live timer with its five level bars, a Pause that pauses and a Stop that finishes", () => {
    const rec = fakeRec({ phase: "recording", elapsed: 12 });
    mount(rec);
    expect(container.querySelector("[data-testid=dock-timer]")!.textContent).toBe("00:12");
    expect(container.querySelectorAll("[data-testid=dock-bars] [data-level]")).toHaveLength(5);
    act(() => byLabel("Pause recording")!.click());
    expect(rec.stop).toHaveBeenCalledTimes(1);
    expect(rec.stopAndTranscribe).not.toHaveBeenCalled();
    act(() => byLabel("Stop recording")!.click());
    expect(rec.stopAndTranscribe).toHaveBeenCalledTimes(1);
  });

  it("moves the bars with the real input level, not a fixed pattern", () => {
    vi.useFakeTimers();
    mount(fakeRec({ phase: "recording", levels: { mic: 0, call: 0 } }));
    mount(fakeRec({ phase: "recording", levels: { mic: 0.9, call: 0.2 } }));
    act(() => void vi.advanceTimersByTime(140 * 2));
    mount(fakeRec({ phase: "recording", levels: { mic: 0.1, call: 0 } }));
    act(() => void vi.advanceTimersByTime(140));
    const levels = [...container.querySelectorAll<HTMLElement>("[data-testid=dock-bars] [data-level]")].map((b) => Number(b.dataset.level));
    expect(levels.slice(-3)).toEqual([0.9, 0.9, 0.1]);
  });

  it("lets someone with canStopOthers stop a recording they are not driving, but never pause it", () => {
    mount(fakeRec({ phase: "recording", drives: false, canStopOthers: false }));
    expect(byLabel("Stop recording")).toBeNull();
    expect(byLabel("Pause recording")).toBeNull();
    mount(fakeRec({ phase: "recording", drives: false, canStopOthers: true }));
    expect(byLabel("Stop recording")).not.toBeNull();
    expect(byLabel("Pause recording")).toBeNull();
  });

  it("waits as a labelled spinner, not text", () => {
    mount(fakeRec({ phase: "stopping" }));
    const status = container.querySelector('[role="status"]')!;
    expect(status.textContent).toBe("Stopping");
    expect(status.querySelector("svg.animate-spin")).not.toBeNull();
    expect(container.textContent).not.toContain("…");
    mount(fakeRec({ phase: "processing" }));
    expect(container.querySelector('[role="status"]')!.textContent).toBe("Transcribing");
  });

  it("is paused when stopped but not committed: resting bars, the frozen time, Resume and Stop", () => {
    const rec = fakeRec({ phase: "review", recordedSeconds: 75 });
    mount(rec);
    expect(container.querySelector("[data-testid=dock-timer]")!.textContent).toBe("01:15");
    const heights = [...container.querySelectorAll<HTMLElement>("[data-testid=dock-bars] span")].map((b) => b.style.transform);
    expect(new Set(heights)).toEqual(new Set(["scaleY(0.2)"]));
    act(() => byLabel("Resume recording")!.click());
    expect(rec.resume).toHaveBeenCalledTimes(1);
    // Stop from a pause is the end: it transcribes, with nothing left to ask.
    act(() => byLabel("Stop recording")!.click());
    expect(rec.finishAndTranscribe).toHaveBeenCalledTimes(1);
    expect(byLabel("Pause recording")).toBeNull();
  });

  it("offers no Resume or Stop from a pause to someone who cannot drive it", () => {
    mount(fakeRec({ phase: "review", canEdit: false, hasTranscript: true }));
    expect(byLabel("Resume recording")).toBeNull();
    expect(byLabel("Stop recording")).toBeNull();
  });

  it("toggles the recording panel, pressed while it is open", () => {
    const rec = fakeRec({ phase: "recording" });
    mount(rec);
    act(() => byLabel("Show recording")!.click());
    expect(rec.setOpen).toHaveBeenCalledWith(true);
    mount(fakeRec({ phase: "done", hasTranscript: true, open: true }));
    expect(byLabel("Hide transcript")!.getAttribute("aria-pressed")).toBe("true");
  });

  it("opens Enhance out of the pill once there is a transcript to enhance, and runs it", () => {
    const rec = fakeRec({ phase: "done", hasTranscript: true });
    mount(rec);
    expect(enhanceWrapper()!.hasAttribute("inert")).toBe(false);
    expect(enhanceWrapper()!.className).toContain("grid-cols-[1fr]");
    expect(buttonText("Enhance notes")).toBeTruthy();
    act(() => buttonText("Enhance notes")!.click());
    expect(rec.enhanceNow).toHaveBeenCalledTimes(1);
  });

  it("keeps Enhance closed while recording, without AI, or without edit access", () => {
    for (const over of [{ phase: "recording" }, { aiEnabled: false }, { canEdit: false }]) {
      mount(fakeRec({ phase: "done", hasTranscript: true, ...over }));
      expect(enhanceWrapper()!.hasAttribute("inert")).toBe(true);
      expect(enhanceWrapper()!.className).toContain("grid-cols-[0fr]");
    }
  });

  it("says Enhance again once notes were enhanced, and shows a spinner while it works", () => {
    mount(fakeRec({ phase: "done", hasTranscript: true, enhancedAt: "2026-12-08T10:00:00Z" }));
    expect(buttonText("Enhance again")).toBeTruthy();
    mount(fakeRec({ phase: "done", hasTranscript: true, enhanceBusy: true, enhanceNotes: null }));
    expect(container.querySelector('[role="status"]')).not.toBeNull();
  });

  it("closes from the X, leaving the recording itself alone", () => {
    const rec = fakeRec({ phase: "recording" });
    const onDismiss = mount(rec);
    act(() => byLabel("Hide recorder")!.click());
    expect(onDismiss).toHaveBeenCalledTimes(1);
    expect(rec.stop).not.toHaveBeenCalled();
  });
});
