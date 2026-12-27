// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { createElement, act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { createRoutesStub } from "react-router";
import { ToastProvider } from "~/components/ui/toast";
import { DialogProvider } from "~/components/ui/dialog";
import { useMeetingRecording, type UseMeetingRecording } from "./use-meeting-recording";
import type { EnhanceMarkEntry } from "./enhance-plan";
import type { LatestRecording } from "./types";
import { resetLiveSession } from "./live-session";
import { releaseRecordingPresence } from "./recording-presence";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const remoteAwareness = vi.hoisted(() => ({ states: new Map<number, unknown>() }));
vi.mock("~/components/doc/collab-doc", () => ({
  acquireCollabDoc: () => ({
    ydoc: { clientID: 1 },
    provider: {
      awareness: {
        getLocalState: () => ({ user: { userId: "me" } }),
        setLocalStateField: () => {},
        getStates: () => remoteAwareness.states,
        on: () => {},
        off: () => {},
      },
    },
  }),
  releaseCollabDoc: () => {},
}));

const toastInfo = vi.hoisted(() => vi.fn());
vi.mock("~/components/ui/toast", async (orig) => {
  const actual = await orig<typeof import("~/components/ui/toast")>();
  return { ...actual, useToast: () => ({ ...actual.useToast(), info: toastInfo }) };
});

function jsonRes(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
}

const backupKey = (doc: string) => `dali:meeting-recording:${doc}`;

function installLocalStoragePolyfill() {
  const store = new Map<string, string>();
  Object.defineProperty(window, "localStorage", {
    configurable: true,
    value: {
      getItem: (k: string) => (store.has(k) ? store.get(k)! : null),
      setItem: (k: string, v: string) => void store.set(k, String(v)),
      removeItem: (k: string) => void store.delete(k),
      clear: () => store.clear(),
    },
  });
}

let container: HTMLDivElement;
let root: Root;
const box: { current: UseMeetingRecording | null } = { current: null };
let docChangeCb: ((e: { marks: EnhanceMarkEntry[]; changes: never[] }) => void) | null = null;
let noteReady = true;
const onApplyEnhance = vi.fn(() => ({ ok: true, priorBlocks: {} }));

type Opts = {
  doc: string;
  url?: string;
  canEdit?: boolean;
  latestRecording?: LatestRecording | null;
  noteState?: boolean;
};

function Harness({ doc, canEdit = true, latestRecording, noteState = true }: Opts) {
  box.current = useMeetingRecording({
    documentName: doc,
    canEdit,
    onInsert: () => true,
    latestRecording,
    getNoteState: () => (noteState && noteReady ? { blocks: [], bodyText: "" } : null),
    onApplyEnhance: onApplyEnhance as never,
    subscribeDocumentChanges: (cb) => {
      docChangeCb = cb as never;
      return () => {
        docChangeCb = null;
      };
    },
  });
  return null;
}

async function mount(opts: Opts) {
  const Stub = createRoutesStub([{ path: "/test", Component: () => createElement(Harness, opts) }]);
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
  await act(async () => {
    root.render(
      createElement(
        ToastProvider,
        null,
        createElement(DialogProvider, null, createElement(Stub, { initialEntries: [opts.url ?? "/test"] })),
      ),
    );
    await new Promise((r) => setTimeout(r, 0));
  });
  await act(async () => {
    await new Promise((r) => setTimeout(r, 0));
  });
}

function seedBackup(doc: string, id: string, aiEnabled = true) {
  window.localStorage.setItem(backupKey(doc), JSON.stringify({ id, link: "l", aiEnabled, captureMode: "desktop" }));
}

const doneBody = (extra: Record<string, unknown> = {}) => ({
  status: "Done",
  channels: [],
  recordedSeconds: 10,
  lines: [{ at: 0, end: 1, text: "hi", speaker: "mic:1", channel: "mic" }],
  speakers: {},
  ...extra,
});

function stubFetch(get: () => Record<string, unknown>) {
  const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    if ((init?.method ?? "GET") === "GET") return jsonRes(get());
    if (url.includes("/api/ai/meeting-notes/enhance")) {
      return jsonRes({
        plan: { blocks: [], actionItems: [] },
        verified: { droppedBlocks: 0, droppedCites: 0, unmatchedOwners: 0 },
        snapshotAt: "2026-01-01T00:00:00Z",
        snapshot: [],
      });
    }
    if (url.includes("/api/collab/versions")) return jsonRes({ ok: true });
    return jsonRes({ ok: true, enhancedAt: "2026-01-01T00:05:00Z", enhancedBy: "Ada" });
  });
  vi.stubGlobal("fetch", fetchMock);
  return fetchMock;
}

const generations = (m: ReturnType<typeof stubFetch>) =>
  m.mock.calls.filter((c) => String(c[0]).includes("/api/ai/meeting-notes/enhance")).length;

beforeEach(() => {
  installLocalStoragePolyfill();
  noteReady = true;
  onApplyEnhance.mockClear();
  toastInfo.mockClear();
});

afterEach(() => {
  act(() => root?.unmount());
  container?.remove();
  vi.unstubAllGlobals();
  vi.useRealTimers();
  resetLiveSession();
  releaseRecordingPresence();
  remoteAwareness.states.clear();
  box.current = null;
  docChangeCb = null;
});

describe("auto-enhance for the recording's owner", () => {
  it("starts Enhance by itself when the owner's note reaches Done, without a toast", async () => {
    seedBackup("ae-1", "r1");
    const f = stubFetch(() => doneBody());
    await mount({ doc: "ae-1" });
    expect(generations(f)).toBe(1);
    expect(onApplyEnhance).toHaveBeenCalledTimes(1);
    expect(box.current!.enhancedAt).toBe("2026-01-01T00:05:00Z");
    expect(toastInfo).not.toHaveBeenCalled();
  });

  it("starts once even as the note re-renders and changes", async () => {
    seedBackup("ae-2", "r2");
    const f = stubFetch(() => doneBody());
    await mount({ doc: "ae-2" });
    await act(async () => {
      docChangeCb?.({ marks: [], changes: [] });
      docChangeCb?.({ marks: [], changes: [] });
      await new Promise((r) => setTimeout(r, 20));
    });
    expect(generations(f)).toBe(1);
  });

  it("does not retry after a failed run", async () => {
    seedBackup("ae-3", "r3");
    const fetchMock = vi.fn(async (_input: RequestInfo | URL, init?: RequestInit) => {
      if ((init?.method ?? "GET") === "GET") return jsonRes(doneBody());
      return jsonRes({ error: "nope" }, 500);
    });
    vi.stubGlobal("fetch", fetchMock);
    await mount({ doc: "ae-3" });
    await act(async () => {
      docChangeCb?.({ marks: [], changes: [] });
      await new Promise((r) => setTimeout(r, 20));
    });
    expect(fetchMock.mock.calls.filter((c) => (c[1] as RequestInit | undefined)?.method === "POST")).toHaveLength(1);
    expect(box.current!.enhanceError).toBe("nope");
  });

  it("starts when the owner opens a Done, untouched recording later", async () => {
    seedBackup("ae-later", "rLater");
    const f = stubFetch(() => doneBody());
    await mount({
      doc: "ae-later",
      latestRecording: { id: "rLater", ownerName: "You", ownerIsYou: true, status: "Done", since: new Date().toISOString() },
    });
    expect(generations(f)).toBe(1);
  });

  it("starts in another browser, with no local backup, when the server says AI is on", async () => {
    const f = stubFetch(() => doneBody({ aiEnabled: true }));
    await mount({
      doc: "ae-other",
      latestRecording: { id: "rOther", ownerName: "You", ownerIsYou: true, status: "Done", since: new Date().toISOString() },
    });
    expect(generations(f)).toBe(1);
  });

  it("stays manual in another browser when the server says AI is off", async () => {
    const f = stubFetch(() => doneBody({ aiEnabled: false }));
    await mount({
      doc: "ae-other-off",
      latestRecording: { id: "rOtherOff", ownerName: "You", ownerIsYou: true, status: "Done", since: new Date().toISOString() },
    });
    expect(generations(f)).toBe(0);
  });

  it("waits for the note to load before starting", async () => {
    seedBackup("ae-wait", "rWait");
    const f = stubFetch(() => doneBody());
    await mount({ doc: "ae-wait", noteState: false });
    expect(box.current!.phase).toBe("done");
    expect(generations(f)).toBe(0);
  });
});

describe("auto-enhance stays off", () => {
  it("for a follower of someone else's recording", async () => {
    vi.useFakeTimers({ toFake: ["setInterval", "clearInterval"] });
    let status = "Recording";
    const f = stubFetch(() => (status === "Done" ? doneBody() : { ...doneBody(), status, lines: [] }));
    await mount({
      doc: "ae-follow",
      latestRecording: { id: "rF", ownerName: "Priya", ownerIsYou: false, status: "Recording", since: new Date().toISOString() },
    });
    expect(box.current!.remote).toEqual({ ownerName: "Priya", ownerIsYou: false });
    status = "Done";
    await act(async () => {
      vi.advanceTimersByTime(3100);
      await new Promise((r) => setTimeout(r, 0));
    });
    await act(async () => {
      await new Promise((r) => setTimeout(r, 0));
    });
    expect(box.current!.phase).toBe("done");
    expect(generations(f)).toBe(0);
  });

  it("for someone else's finished recording, even with AI on for this browser", async () => {
    seedBackup("ae-other", "rO");
    const f = stubFetch(() => doneBody());
    await mount({
      doc: "ae-other",
      latestRecording: { id: "rO", ownerName: "Priya", ownerIsYou: false, status: "Done", since: new Date().toISOString() },
    });
    expect(box.current!.phase).toBe("done");
    expect(generations(f)).toBe(0);
  });

  it("for a ?transcript= viewer", async () => {
    seedBackup("ae-param", "rP");
    const f = stubFetch(() => doneBody());
    await mount({ doc: "ae-param", url: "/test?transcript=rP" });
    expect(box.current!.phase).toBe("done");
    expect(generations(f)).toBe(0);
  });

  it("for a viewer without edit access", async () => {
    seedBackup("ae-ro", "rRo");
    const f = stubFetch(() => doneBody());
    await mount({ doc: "ae-ro", canEdit: false });
    expect(generations(f)).toBe(0);
  });

  it("when AI is off, and still toasts", async () => {
    seedBackup("ae-noai", "rN", false);
    const f = stubFetch(() => doneBody());
    await mount({ doc: "ae-noai" });
    expect(generations(f)).toBe(0);
    expect(toastInfo).toHaveBeenCalledWith("Transcript ready.");
  });

  it("when the transcript was already inserted", async () => {
    seedBackup("ae-ins", "rI");
    const f = stubFetch(() => doneBody({ insertedAt: "2026-01-01T00:01:00Z" }));
    await mount({ doc: "ae-ins" });
    expect(generations(f)).toBe(0);
  });

  it("when the note was already enhanced", async () => {
    seedBackup("ae-enh", "rE");
    const f = stubFetch(() => doneBody({ enhancedAt: "2026-01-01T00:02:00Z" }));
    await mount({ doc: "ae-enh" });
    expect(generations(f)).toBe(0);
  });

  it("while the doc has pending Enhance marks", async () => {
    seedBackup("ae-marks", "rM");
    const f = stubFetch(() => doneBody());
    noteReady = false;
    await mount({ doc: "ae-marks" });
    await act(async () => {
      docChangeCb?.({ marks: [{ id: "b1", mark: "enhance-added", type: "paragraph", text: "x" }], changes: [] });
      noteReady = true;
      await new Promise((r) => setTimeout(r, 20));
    });
    await act(async () => {
      docChangeCb?.({ marks: [{ id: "b1", mark: "enhance-added", type: "paragraph", text: "x" }], changes: [] });
      await new Promise((r) => setTimeout(r, 20));
    });
    expect(box.current!.pendingMarks).toHaveLength(1);
    expect(generations(f)).toBe(0);
  });

  it("when no speech was captured", async () => {
    seedBackup("ae-empty", "rEm");
    const f = stubFetch(() => doneBody({ lines: [] }));
    await mount({ doc: "ae-empty" });
    expect(generations(f)).toBe(0);
  });

  it("when transcription failed", async () => {
    seedBackup("ae-fail", "rFl");
    const f = stubFetch(() => ({ status: "Failed", channels: [], recordedSeconds: 1, lines: [], speakers: {}, error: "boom" }));
    await mount({ doc: "ae-fail" });
    expect(box.current!.phase).toBe("failed");
    expect(generations(f)).toBe(0);
  });
});
