// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, createElement, type ReactNode } from "react";
import { createRoutesStub, Link } from "react-router";
import type * as Y from "yjs";
import { renderDom } from "~/test-utils/render";

const toastError = vi.hoisted(() => vi.fn());
const saved = vi.hoisted(() => ({ rooms: {} as Record<string, string>, live: {} as Record<string, unknown> }));

vi.mock("@hocuspocus/provider", () => ({
  HocuspocusProvider: class {
    constructor({ name, document }: { name: string; document: Y.Doc }) {
      saved.live[name] = document;
      setTimeout(() => {
        const map = document.getMap("shared");
        if (saved.rooms[name]) document.transact(() => map.set("value", saved.rooms[name]), "remote");
        for (const f of this.onSynced) f();
      });
    }
    private onSynced: (() => void)[] = [];
    on(event: string, f: () => void) {
      if (event === "synced") this.onSynced.push(f);
    }
    off(_event: string, f: () => void) {
      this.onSynced = this.onSynced.filter((x) => x !== f);
    }
    destroy() {}
  },
}));
vi.mock("~/lib/db.server");
vi.mock("~/hooks/useUserTimeZone", () => ({ useUserTimeZone: () => "America/New_York" }));
vi.mock("~/components/ui/toast", () => ({ useToast: () => ({ error: toastError, success: vi.fn() }) }));
vi.mock("~/components/doc", async () => ({ DocEditor: () => null, EnhanceReviewContext: (await import("react")).createContext(null) }));
vi.mock("~/components/meeting-recorder/RecordingMount", () => ({ RecordingMount: ({ children }: { children: (rec: null) => ReactNode }) => children(null) }));
vi.mock("~/components/RecordingPresencePill", () => ({ RecordingPresencePill: () => null }));
vi.mock("~/components/collab/PresenceProvider", () => ({ PresenceProvider: ({ children }: { children: ReactNode }) => children }));
vi.mock("~/components/collab/PresenceBar", () => ({ PresenceBar: () => null }));
vi.mock("~/hiring/components/ApplicationViewer", () => ({ ApplicationViewer: () => null }));
vi.mock("~/hiring/components/ApplicantEmailPanel", () => ({ ApplicantEmailPanel: () => null }));

const { default: InterviewPage } = await import("~/hiring/routes/interviews.$interviewId");

type Interview = { id: string; status: string; recommendation: string | null };
let interviews: Record<string, Interview>;
const fetchMock = vi.fn();
let el: HTMLElement;

const pageData = (interview: Interview) => ({
  interview: {
    ...interview,
    startTime: "2026-11-01T14:00:00Z",
    endTime: "2026-11-01T14:30:00Z",
    applicationCycleId: "c1",
    assignments: [],
    domainApplication: { domain: { name: "Design" }, reviews: [], application: { id: "app", user: { firstName: "Ada", lastName: interview.id }, applicationCycle: { name: "26F" } } },
  },
  referenceLabels: {},
  myAssignment: { id: "as-1" },
  criteriaByKey: {},
  collabToken: "t",
  userName: "Me",
  currentUserId: "u1",
  presencePhotoUrl: null,
  presenceSubtitle: null,
  educationEngagement: [],
  hiringEventEngagement: [],
  priorApplications: [],
  emailEngagement: null,
  blinded: false,
  isCore: true,
  latestRecording: null,
});

const settle = () => act(async () => void (await new Promise((r) => setTimeout(r, 20))));
const press = async (name: string) => {
  const found = [...el.querySelectorAll<HTMLElement>("button, a")].find((b) => b.textContent?.trim() === name);
  await act(async () => found!.click());
  await settle();
};
const picked = () => [...el.querySelectorAll('[role=radio][aria-checked="true"]')].map((r) => r.textContent);
const markComplete = () => [...el.querySelectorAll("button")].find((b) => b.textContent === "Mark complete");

async function open(id: string) {
  const Stub = createRoutesStub([
    {
      path: "/hiring/interviews/:id",
      Component: () => createElement("div", null, createElement(Link, { to: "/hiring/interviews/B" }, "Open B"), createElement(InterviewPage)),
      loader: ({ params }: { params: { id?: string } }) => pageData(interviews[params.id!]),
    },
  ] as never);
  el = renderDom(createElement(Stub, { initialEntries: [`/hiring/interviews/${id}`] })).container;
  await settle();
}

beforeEach(() => {
  toastError.mockClear();
  saved.rooms = {};
  interviews = {
    A: { id: "A", status: "Completed", recommendation: "Hire" },
    B: { id: "B", status: "Scheduled", recommendation: null },
  };
  fetchMock.mockReset().mockImplementation(async (url: string, init: { method: string; body?: string }) => {
    const id = url.split("/").at(-2)!;
    interviews[id] =
      init.method === "DELETE"
        ? { ...interviews[id], status: "Scheduled" }
        : { ...interviews[id], status: "Completed", recommendation: JSON.parse(init.body!).recommendation };
    return { ok: true, status: 200, json: async () => ({}) };
  });
  vi.stubGlobal("fetch", fetchMock);
});
afterEach(() => vi.unstubAllGlobals());

describe("going from one interview to the next", () => {
  it("starts the next one unfinished with nothing picked", async () => {
    await open("A");
    expect(el.textContent).toContain("Done");
    await press("Open B");
    expect(el.textContent).not.toContain("Done");
    expect(picked()).toEqual([]);
    expect(markComplete()?.disabled).toBe(true);
  });
});

describe("reopening an interview", () => {
  it("shows the new recommendation once it is completed again", async () => {
    await open("A");
    await press("Reopen");
    expect(el.textContent).toContain("Scheduled");
    await press("No hire");
    await press("Mark complete");
    expect(interviews.A.recommendation).toBe("No Hire");
    expect(el.textContent).toContain("No hire");
    expect(el.textContent).not.toMatch(/(?<!No )hire/i);
  });

  it("shows Scheduled on a page that loaded while it was still completed", async () => {
    await open("A");
    const room = saved.live["interview:A:rec-status"] as Y.Doc;
    await act(async () => void room.getMap("shared").set("value", ""));
    expect(el.textContent).toContain("Scheduled");
    expect(el.textContent).not.toContain("Completed");
  });
});

describe("a change the server refused", () => {
  it.each([
    ["is refused", async () => ({ ok: false, status: 500, json: async () => ({}) })],
    ["never arrives", async () => Promise.reject(new TypeError("Failed to fetch"))],
  ])("says so when completing %s, and stays open", async (_how, response) => {
    fetchMock.mockImplementation(response);
    await open("B");
    await press("Hire");
    await press("Mark complete");
    expect(toastError).toHaveBeenCalledWith(expect.stringContaining("Could not mark the interview complete"));
    expect(markComplete()).toBeDefined();
  });

  it("says so when reopening is refused, and stays done", async () => {
    fetchMock.mockImplementation(async () => ({ ok: false, status: 403, json: async () => ({}) }));
    await open("A");
    await press("Reopen");
    expect(toastError).toHaveBeenCalledWith(expect.stringContaining("Could not reopen the interview"));
    expect(markComplete()).toBeUndefined();
  });
});
