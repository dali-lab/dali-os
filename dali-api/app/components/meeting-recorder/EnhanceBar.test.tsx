// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { createElement, act } from "react";
import { EnhanceBar } from "./EnhanceBar";
import { makeRec, mountDom } from "./test-support";
import type { UseMeetingRecording } from "./use-meeting-recording";
import type { RecordingProgress } from "./types";

afterEach(() => {
  document.body.innerHTML = "";
});

function mountBar(rec: UseMeetingRecording) {
  return mountDom(createElement(EnhanceBar, { rec }));
}

function button(container: ParentNode, text: string): HTMLButtonElement {
  const found = [...container.querySelectorAll("button")].find((b) => b.textContent?.trim() === text);
  if (!found) throw new Error(`no button "${text}"`);
  return found as HTMLButtonElement;
}

function click(el: Element) {
  act(() => {
    el.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true }));
  });
}

const progress = (extra: Partial<RecordingProgress>): RecordingProgress => ({
  stage: "transcribing",
  channel: 1,
  channels: 1,
  completed: 0,
  total: 12,
  audioSeconds: 3480,
  ...extra,
});

const marks = [
  { id: "b1", mark: "enhance-added" as const, type: "paragraph", text: "x" },
  { id: "b2", mark: "enhance-added" as const, type: "paragraph", text: "y" },
];

const notes = (verified = { droppedBlocks: 0, droppedCites: 0, unmatchedOwners: 0 }) => ({
  plan: { blocks: [], actionItems: [] },
  verified,
  snapshotAt: "x",
  snapshot: [],
});

describe("EnhanceBar leaves transcribing to the panel", () => {
  it("renders nothing at any stage, so no second loading animation sits above the note", () => {
    for (const [stage, extra] of [
      ["starting", {}],
      ["fetching", progress({ stage: "fetching", completed: 3 })],
      ["transcribing", progress({ completed: 6 })],
      ["labeling", progress({ stage: "labeling", completed: 4 })],
    ] as const) {
      const rec = makeRec({ phase: "processing", processingStage: stage, progress: stage === "starting" ? null : extra } as Partial<UseMeetingRecording>);
      const { container, unmount } = mountBar(rec);
      expect(container.textContent).toBe("");
      expect(container.querySelector("svg, [data-dot]")).toBeNull();
      unmount();
    }
  });
});

describe("EnhanceBar leaves ready and inserted to the dock", () => {
  it("renders nothing once the transcript is ready, whether or not AI is on, for editors and viewers", () => {
    for (const extra of [{}, { aiEnabled: false }, { canEdit: false }, { insertedAt: "2026-10-10T00:00:00Z" }]) {
      const { container, unmount } = mountBar(makeRec({ phase: "done", hasTranscript: true, ...extra } as Partial<UseMeetingRecording>));
      expect(container.textContent).toBe("");
      unmount();
    }
  });
});

describe("EnhanceBar generating and stale", () => {
  it("generating: the panel's spinner carries it, so the bar shows nothing", () => {
    const { container, unmount } = mountBar(makeRec({ phase: "done", enhanceBusy: true }));
    expect(container.textContent).toBe("");
    expect(container.querySelector("[data-dot]")).toBeNull();
    unmount();
  });

  it("stalePreview: existing copy and actions", () => {
    const rec = makeRec({ phase: "done", stalePreview: true });
    const { container, unmount } = mountBar(rec);
    expect(container.textContent).toContain("Someone enhanced this note after your preview.");
    click(button(container, "Cancel"));
    expect(rec.dismissStalePreview).toHaveBeenCalled();
    click(button(container, "Reload preview"));
    expect(rec.reloadStalePreview).toHaveBeenCalled();
    unmount();
  });
});

describe("EnhanceBar pending review", () => {
  const pending = (extra: Partial<UseMeetingRecording> = {}) =>
    makeRec({ phase: "done", pendingMarks: marks, enhanceNotes: notes(), ...extra });

  it("counts suggestions and shows the hint", () => {
    const { container, unmount } = mountBar(pending());
    expect(container.textContent).toContain("2 suggestions from the transcript");
    expect(container.textContent).toContain("Edit any line to keep it. Your own lines stay as typed.");
    unmount();
  });

  it("singular for one", () => {
    const { container, unmount } = mountBar(pending({ pendingMarks: marks.slice(0, 1) }));
    expect(container.textContent).toContain("1 suggestion from the transcript");
    unmount();
  });

  it("Keep all and Revert all call the rec", () => {
    const rec = pending();
    const { container, unmount } = mountBar(rec);
    click(button(container, "Keep all"));
    expect(rec.keepAll).toHaveBeenCalledTimes(1);
    click(button(container, "Revert all"));
    expect(rec.revertAll).toHaveBeenCalledTimes(1);
    unmount();
  });

  it("the menu offers Enhance again and, for Core, Discard", () => {
    const rec = pending({ canDiscard: true });
    const { unmount } = mountBar(rec);
    act(() => {
      (document.querySelector('[aria-label="Actions for these notes"]') as HTMLElement).click();
    });
    const items = [...document.querySelectorAll('[role="menuitem"]')];
    expect(items.map((i) => i.textContent)).toEqual([
      "Enhance againRebuilds the notes from the current text and the transcript.",
      "Discard recording",
    ]);
    act(() => {
      (items[0] as HTMLElement).click();
    });
    expect(rec.revertAllAndEnhanceAgain).toHaveBeenCalledTimes(1);
    unmount();
  });

  it("the menu hides Discard without the guard", () => {
    const { unmount } = mountBar(pending({ canDiscard: false }));
    act(() => {
      (document.querySelector('[aria-label="Actions for these notes"]') as HTMLElement).click();
    });
    expect([...document.querySelectorAll('[role="menuitem"]')]).toHaveLength(1);
    unmount();
  });

  it("a viewer who cannot edit sees the count and no actions", () => {
    const { container, unmount } = mountBar(pending({ canEdit: false }));
    expect(container.textContent).toContain("2 suggestions from the transcript");
    expect(container.textContent).not.toContain("Keep all");
    expect(container.textContent).not.toContain("Edit any line");
    expect(container.querySelector('[aria-label="Actions for these notes"]')).toBeNull();
    unmount();
  });

  it("shows the dropped and skipped caveats only when present", () => {
    const quiet = mountBar(pending());
    expect(quiet.container.textContent).not.toContain("couldn't be verified");
    expect(quiet.container.textContent).not.toContain("left as typed");
    quiet.unmount();

    const rec = pending({
      enhanceNotes: notes({ droppedBlocks: 2, droppedCites: 1, unmatchedOwners: 0 }),
      enhanceSkipped: 1,
    });
    const { container, unmount } = mountBar(rec);
    expect(container.textContent).toContain("2 additions couldn't be verified against the transcript and were left out.");
    expect(container.textContent).toContain("1 citation didn't match the transcript and was dropped.");
    expect(container.textContent).toContain("1 block changed while this ran and was left as typed.");
    unmount();
  });
});

describe("EnhanceBar other states", () => {
  it("recording: warns when no sound has been detected, and shows nothing otherwise", () => {
    const silent = mountBar(makeRec({ phase: "recording", noSound: true }));
    expect(silent.container.textContent).toContain("No sound detected");
    silent.unmount();

    const fine = mountBar(makeRec({ phase: "recording", noSound: false }));
    expect(fine.container.textContent).toBe("");
    fine.unmount();
  });

  it("recording: names the mic device when the desktop app reports it silent", () => {
    const { container, unmount } = mountBar(makeRec({ phase: "recording", noSound: true, micDevice: "iPhone Microphone" }));
    expect(container.textContent).toContain("Your mic isn't picking up sound");
    expect(container.textContent).toContain("Nothing is coming from iPhone Microphone.");
    unmount();
  });

  it("recording: says call audio is off when the permission is denied", () => {
    const { container, unmount } = mountBar(makeRec({ phase: "recording", callAudioOff: true }));
    expect(container.textContent).toContain("Call audio is off");
    expect(container.textContent).toContain("Screen & System Audio Recording");
    unmount();
  });

  it("recording: a silent mic outranks call audio being off", () => {
    const { container, unmount } = mountBar(
      makeRec({ phase: "recording", noSound: true, micDevice: "USB Mic", callAudioOff: true }),
    );
    expect(container.textContent).toContain("Your mic isn't picking up sound");
    expect(container.textContent).not.toContain("Call audio is off");
    unmount();
  });

  it("noSpeech: says nothing was captured and offers no Insert or Enhance", () => {
    const { container } = mountBar(makeRec({ phase: "done", hasTranscript: false, aiEnabled: true }));
    expect(container.textContent).toContain("No speech was captured");
    expect(container.textContent).not.toContain("Transcript ready");
    expect(container.textContent).not.toContain("Insert transcript");
    expect(container.textContent).not.toContain("Enhance notes");
  });

  it.each([
    ["recording", { phase: "recording" as const }],
    ["review", { phase: "review" as const }],
    ["enhanced", { phase: "done" as const, enhancedAt: "2026-10-10T00:00:00Z", reviewedAt: "2026-10-10T01:00:00Z" }],
    ["idle", { phase: "idle" as const }],
  ])("renders nothing while %s", (_name, extra) => {
    const { container, unmount } = mountBar(makeRec(extra));
    expect(container.textContent).toBe("");
    unmount();
  });
});

describe("EnhanceBar failed", () => {
  const failed = (extra: Partial<UseMeetingRecording> = {}) => makeRec({ phase: "failed", ...extra });

  it("says what happened, with the server's error when there is one", () => {
    const { container, unmount } = mountBar(failed({ error: "The audio could not be decoded." }));
    expect(container.textContent).toContain("Transcription failed");
    expect(container.textContent).toContain("The audio could not be decoded.");
    unmount();
  });

  it("falls back to a generic message", () => {
    const { container, unmount } = mountBar(failed({ error: null }));
    expect(container.textContent).toContain("Something went wrong while transcribing.");
    unmount();
  });

  it("offers Try again to the driver and Discard when allowed", () => {
    const rec = failed();
    const { container, unmount } = mountBar(rec);
    click(button(container, "Try again"));
    expect(rec.retryProcessing).toHaveBeenCalledTimes(1);
    click(container.querySelector('[aria-label="Discard recording"]')!);
    expect(rec.discard).toHaveBeenCalledTimes(1);
    unmount();
  });

  it("hides Try again for a follower or a finalized recording, and Discard without the guard", () => {
    const follower = mountBar(failed({ drives: false, canDiscard: false }));
    expect(follower.container.textContent).not.toContain("Try again");
    expect(follower.container.querySelector('[aria-label="Discard recording"]')).toBeNull();
    follower.unmount();
    const done = mountBar(failed({ finalized: true }));
    expect(done.container.textContent).not.toContain("Try again");
    done.unmount();
  });

  it("shows a viewer the text only", () => {
    const { container, unmount } = mountBar(failed({ canEdit: false }));
    expect(container.textContent).toContain("Transcription failed");
    expect(container.querySelectorAll("button")).toHaveLength(0);
    unmount();
  });
});

describe("EnhanceBar after Enhance is undone", () => {
  const enhanced = (extra: Partial<UseMeetingRecording> = {}) =>
    makeRec({
      phase: "done",
      hasTranscript: true,
      enhancedAt: "2026-10-10T00:00:00Z",
      getNoteState: () => ({ blocks: [{ id: "p", type: "paragraph", text: "typed" }], bodyText: "typed" }),
      enhanceNotes: {
        plan: { blocks: [], actionItems: [{ text: "Send the catering quote", ownerName: null, ownerUserId: null, due: null }] },
        verified: { droppedBlocks: 0, droppedCites: 0, unmatchedOwners: 0 },
        snapshotAt: "x",
        snapshot: [],
      },
      ...extra,
    });

  it("leaves Enhance notes again to the dock when none of Enhance's lines remain and the note was never reviewed", () => {
    const { container, unmount } = mountBar(enhanced());
    expect(container.textContent).toBe("");
    unmount();
  });

  it("stays quiet once the note was reviewed", () => {
    const { container, unmount } = mountBar(enhanced({ reviewedAt: "2026-10-10T01:00:00Z" }));
    expect(container.textContent).toBe("");
    unmount();
  });

  it("stays quiet while Enhance's action item is still a suggestion line in the note", () => {
    const rec = enhanced({
      getNoteState: () => ({
        blocks: [
          { id: "h", type: "heading", text: "Tasks" },
          { id: "c", type: "paragraph", text: "Send the catering quote" },
        ],
        bodyText: "",
      }),
    });
    const { container, unmount } = mountBar(rec);
    expect(container.textContent).not.toContain("Transcript ready");
    unmount();
  });

  it("stays quiet while an old checklist line is still under an Action items heading", () => {
    const rec = enhanced({
      getNoteState: () => ({
        blocks: [
          { id: "h", type: "heading", text: "Action items" },
          { id: "c", type: "checkListItem", text: "Send the catering quote" },
        ],
        bodyText: "",
      }),
    });
    const { container, unmount } = mountBar(rec);
    expect(container.textContent).not.toContain("Transcript ready");
    unmount();
  });

  it("stays quiet while the item is a task block in the note", () => {
    const rec = enhanced({
      getNoteState: () => ({ blocks: [{ id: "t", type: "task", text: "Send the catering quote" }], bodyText: "" }),
    });
    const { container, unmount } = mountBar(rec);
    expect(container.textContent).not.toContain("Transcript ready");
    unmount();
  });

  it("shows no task bar when the only matching line sits outside the Tasks section", () => {
    const rec = enhanced({
      getNoteState: () => ({ blocks: [{ id: "c", type: "paragraph", text: "Send the catering quote" }], bodyText: "" }),
    });
    const { container, unmount } = mountBar(rec);
    expect(container.textContent).toBe("");
    unmount();
  });

  it("stays quiet when the note state is not available yet", () => {
    const { container, unmount } = mountBar(enhanced({ getNoteState: () => null }));
    expect(container.textContent).toBe("");
    unmount();
  });

  it("stays quiet after an Enhance that found no action items", () => {
    const { container, unmount } = mountBar(enhanced({ enhanceNotes: notes() }));
    expect(container.textContent).toBe("");
    unmount();
  });

  it("stays quiet after an Enhance with no action items once the transcript is inserted", () => {
    const { container, unmount } = mountBar(
      enhanced({ enhanceNotes: notes(), insertedAt: "2026-10-10T00:05:00Z" }),
    );
    expect(container.textContent).not.toContain("Transcript ready");
    expect(container.textContent).not.toContain("Insert transcript");
    unmount();
  });
});

describe("EnhanceBar review title and notes", () => {
  const withOrder = (ids: string[], extra: Partial<UseMeetingRecording> = {}) =>
    makeRec({
      phase: "done",
      pendingMarks: ["b3", "b1", "b2"].map((id) => ({ id, mark: "enhance-added" as const, type: "paragraph", text: id })),
      enhanceNotes: notes(),
      getNoteState: () => ({ blocks: ids.map((id) => ({ id, type: "paragraph", text: id })), bodyText: "" }),
      ...extra,
    });

  it("jumps to the next suggestion in document order, cycling", () => {
    const rec = withOrder(["b1", "x", "b2", "b3"]);
    const { container, unmount } = mountBar(rec);
    const title = button(container, "3 suggestions from the transcript");
    for (let i = 0; i < 4; i++) click(title);
    expect((rec.scrollToBlock as ReturnType<typeof vi.fn>).mock.calls.map((c) => c[0])).toEqual(["b1", "b2", "b3", "b1"]);
    unmount();
  });

  it("falls back to the mark order when the note state is unavailable, and works for viewers", () => {
    const rec = withOrder([], { canEdit: false, getNoteState: () => null });
    const { container, unmount } = mountBar(rec);
    click(button(container, "3 suggestions from the transcript"));
    expect(rec.scrollToBlock).toHaveBeenCalledWith("b3");
    unmount();
  });

  it("shows the enhance error in the review bar only (the panel shows it otherwise)", () => {
    const review = mountBar(withOrder(["b1", "b2", "b3"], { enhanceError: "Couldn't save." }));
    expect(review.container.textContent).toContain("Couldn't save.");
    review.unmount();
    const generating = mountBar(makeRec({ phase: "done", enhanceBusy: true, enhanceError: "Couldn't save." }));
    expect(generating.container.textContent).toBe("");
    generating.unmount();
    const quiet = mountBar(withOrder(["b1", "b2", "b3"]));
    expect(quiet.container.textContent).not.toContain("Couldn't save.");
    quiet.unmount();
  });
});
