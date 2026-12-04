// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { createRoutesStub } from "react-router";

vi.mock("~/components/meeting-recorder/RecordStartSheet", () => ({
  RecordStartSheet: () => createElement("div", { "data-testid": "start-sheet" }),
}));

const { NoteMeetingStrip, stripRecorderFor } = await import("./NoteMeetingStrip");

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let container: HTMLDivElement;
let root: Root;

function fakeRec(over: Record<string, unknown> = {}) {
  return {
    canShowRecorder: true,
    canEdit: true,
    phase: "idle",
    elapsed: 0,
    drives: true,
    open: false,
    hasTranscript: false,
    aiEnabled: true,
    enhancedAt: null,
    recordedSeconds: 0,
    setOpen: vi.fn(),
    stop: vi.fn(),
    enhanceNow: vi.fn(),
    ...over,
  };
}

const attendance = {
  meetingId: "m1",
  occurrenceStart: "2026-11-05T15:00:00.000Z",
  meetingLabel: "Core",
  canMark: true,
  walletConfigured: false,
  rows: [],
};

const rows = [
  { userId: "a", name: "Ada", present: true },
  { userId: "b", name: "Bo", present: false },
  { userId: "c", name: "Cy", present: true },
];

async function mount(
  rec: ReturnType<typeof fakeRec> | null,
  { rosterOpen = false, onToggleRoster = vi.fn() }: { rosterOpen?: boolean; onToggleRoster?: () => void } = {},
) {
  const Stub = createRoutesStub([
    {
      path: "*",
      Component: () =>
        createElement(NoteMeetingStrip, {
          title: "Fall kickoff",
          source: { startIso: "2026-11-05T15:00:00.000Z", location: null, roomNames: ["Studio A"] },
          attendance,
          rows,
          rosterOpen,
          onToggleRoster,
          rec: rec as never,
        }),
    },
  ]);
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
  await act(async () => {
    root.render(createElement(Stub, { initialEntries: ["/documents/n1"] }));
  });
}

const buttons = () => [...container.querySelectorAll("button")];
const byText = (t: string) => buttons().find((b) => b.textContent?.includes(t))!;

afterEach(() => {
  act(() => root.unmount());
  container.remove();
  document.body.innerHTML = "";
});

describe("NoteMeetingStrip", () => {
  it("shows Attendance first with the live count, and the room in the subtitle", async () => {
    await mount(fakeRec());
    expect(buttons()[0].textContent).toContain("Attendance");
    expect(buttons()[0].textContent).toContain("2 of 3");
    expect(container.querySelector("[data-testid=meeting-strip-subtitle]")!.textContent).toContain("Studio A");
  });

  it("toggles the roster panel from the Attendance button and shows it pressed while open", async () => {
    const onToggleRoster = vi.fn();
    await mount(fakeRec(), { onToggleRoster });
    await act(async () => buttons()[0].click());
    expect(onToggleRoster).toHaveBeenCalledTimes(1);
    await act(async () => root.unmount());
    container.remove();
    await mount(fakeRec(), { rosterOpen: true });
    expect(buttons()[0].getAttribute("aria-pressed")).toBe("true");
  });

  it("starts the existing recorder path: Record opens the start sheet through rec.setOpen", async () => {
    const rec = fakeRec();
    await mount(rec);
    expect(container.querySelector("[data-testid=start-sheet]")).not.toBeNull();
    await act(async () => byText("Record").click());
    expect(rec.setOpen).toHaveBeenCalledWith(true);
  });

  it("while recording, the timer chip toggles the recording panel instead of stopping", async () => {
    const rec = fakeRec({ phase: "recording", elapsed: 768 });
    await mount(rec);
    const chip = container.querySelector<HTMLElement>("[data-testid=meeting-strip-timer]")!.closest("button")!;
    expect(chip.textContent).toContain("12:48");
    expect(container.textContent).not.toContain("Stop recording");
    await act(async () => chip.click());
    expect(rec.setOpen).toHaveBeenCalledWith(true);
    expect(rec.stop).not.toHaveBeenCalled();
  });

  it("shows Transcribing while the recording processes", async () => {
    const rec = fakeRec({ phase: "processing" });
    await mount(rec);
    await act(async () => byText("Transcribing").click());
    expect(rec.setOpen).toHaveBeenCalledWith(true);
  });

  it("shows Recorded N min, Transcript and Enhance notes after a recording", async () => {
    const rec = fakeRec({ phase: "done", hasTranscript: true, recordedSeconds: 2520 });
    await mount(rec);
    expect(container.querySelector("[data-testid=meeting-strip-subtitle]")!.textContent).toContain("Recorded 42 min");
    await act(async () => byText("Enhance notes").click());
    expect(rec.enhanceNow).toHaveBeenCalledTimes(1);
    await act(async () => byText("Transcript").click());
    expect(rec.setOpen).toHaveBeenCalledWith(true);
  });

  it("offers no recorder controls without a recorder", async () => {
    await mount(null);
    expect(buttons().map((b) => b.textContent)).toEqual(["Attendance2 of 3"]);
  });
});

describe("stripRecorderFor", () => {
  it("hides Record from someone who cannot edit, and hides Enhance once enhanced", () => {
    expect(stripRecorderFor(fakeRec({ canEdit: false }) as never)).toBeNull();
    const done = stripRecorderFor(fakeRec({ phase: "done", hasTranscript: true, enhancedAt: "2026-11-05" }) as never);
    expect(done).toMatchObject({ phase: "after", onEnhance: undefined });
  });

  it("only lets the recorder's owner stop", () => {
    const other = stripRecorderFor(fakeRec({ phase: "recording", drives: false }) as never);
    expect(other).toMatchObject({ phase: "recording", onStop: undefined });
  });

  it("maps processing onto its own strip phase", () => {
    expect(stripRecorderFor(fakeRec({ phase: "processing" }) as never)).toMatchObject({ phase: "processing" });
  });
});
