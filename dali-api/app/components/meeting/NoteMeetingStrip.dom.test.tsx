// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { createRoutesStub } from "react-router";

vi.mock("~/components/meeting-recorder/RecordStartSheet", () => ({
  RecordStartSheet: () => createElement("div", { "data-testid": "start-sheet" }),
}));

const { NoteAttendanceButton, NoteRecordButton, stripRecorderFor } = await import("./NoteMeetingStrip");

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

async function mountNode(node: React.ReactElement) {
  const Stub = createRoutesStub([{ path: "*", Component: () => node }]);
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
  await act(async () => {
    root.render(createElement(Stub, { initialEntries: ["/documents/n1"] }));
  });
}

const mountAttendance = (over: { rosterOpen?: boolean; onToggleRoster?: () => void } = {}) =>
  mountNode(
    createElement(NoteAttendanceButton, {
      rows,
      rosterOpen: over.rosterOpen ?? false,
      onToggleRoster: over.onToggleRoster ?? vi.fn(),
    }),
  );

const buttons = () => [...container.querySelectorAll("button")];
const byLabel = (l: string) => container.querySelector<HTMLButtonElement>(`[aria-label="${l}"]`);

afterEach(() => {
  act(() => root.unmount());
  container.remove();
  document.body.innerHTML = "";
});

describe("NoteAttendanceButton", () => {
  it("shows the live count and toggles the roster", async () => {
    const onToggleRoster = vi.fn();
    await mountAttendance({ onToggleRoster });
    expect(buttons()[0].getAttribute("aria-label")).toBe("Attendance");
    expect(buttons()[0].textContent).toContain("2 of 3");
    await act(async () => buttons()[0].click());
    expect(onToggleRoster).toHaveBeenCalledTimes(1);
  });

  it("shows pressed while the roster panel is open", async () => {
    await mountAttendance({ rosterOpen: true });
    expect(buttons()[0].getAttribute("aria-pressed")).toBe("true");
  });
});

describe("NoteRecordButton", () => {
  const mountButton = (rec: ReturnType<typeof fakeRec> | null, dockHidden: boolean, onShowDock = vi.fn()) =>
    mountNode(createElement(NoteRecordButton, { rec: rec as never, dockHidden, onShowDock }));

  it("adds no buttons while the dock is showing, but still carries the start sheet", async () => {
    await mountButton(fakeRec({ phase: "recording", elapsed: 5 }), false);
    expect(buttons()).toHaveLength(0);
    expect(container.querySelector("[data-testid=start-sheet]")).not.toBeNull();
  });

  it("brings the dock back with a microphone once it is put away", async () => {
    const onShowDock = vi.fn();
    await mountButton(fakeRec(), true, onShowDock);
    expect(byLabel("Show recorder")!.querySelector("svg.lucide-mic")).not.toBeNull();
    await act(async () => byLabel("Show recorder")!.click());
    expect(onShowDock).toHaveBeenCalledTimes(1);
  });

  it("keeps the live timer in the page bar while the dock is away", async () => {
    const onShowDock = vi.fn();
    await mountButton(fakeRec({ phase: "recording", elapsed: 768 }), true, onShowDock);
    const chip = byLabel("Show recorder")!;
    expect(chip.textContent).toContain("12:48");
    await act(async () => chip.click());
    expect(onShowDock).toHaveBeenCalledTimes(1);
  });

  it("renders nothing for someone who cannot record, and no start sheet without a recorder", async () => {
    await mountButton(fakeRec({ canEdit: false }), true);
    expect(buttons()).toHaveLength(0);
    act(() => root.unmount());
    container.remove();
    await mountButton(null, true);
    expect(buttons()).toHaveLength(0);
    expect(container.querySelector("[data-testid=start-sheet]")).toBeNull();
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
