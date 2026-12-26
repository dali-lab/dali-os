// @vitest-environment jsdom
import { act } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { buildTimelineEpics } from "~/projects/lib/timeline-epics";
import { boardData, cleanup, click, defaultOptions, flush, render } from "../../__tests__/harness";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const day = (s: string) => new Date(`${s}T00:00:00.000Z`);
const terms = [{ code: "26F", startsAt: "2026-09-14T00:00:00.000Z", endsAt: "2026-11-24T00:00:00.000Z" }];
type Post = { body: Record<string, string>; answer: (status?: number) => Promise<void> };
let posts: Post[];

beforeEach(() => {
  posts = [];
  vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockReturnValue({ width: 1000, left: 0, right: 1000, top: 0, bottom: 0, height: 0, x: 0, y: 0, toJSON() {} } as DOMRect);
  vi.stubGlobal(
    "fetch",
    vi.fn((_url: string, init?: RequestInit) => {
      if ((init?.method ?? "GET") === "GET") return Promise.resolve({ ok: true, status: 200, json: async () => ({}) } as Response);
      return new Promise<Response>((resolve) => {
        posts.push({
          body: JSON.parse(String(init!.body)) as Post["body"],
          answer: async (status = 200) => {
            await act(async () => resolve({ ok: status < 400, status, json: async () => (status < 400 ? { ok: true } : { error: "Not saved" }) } as Response));
            await flush();
          },
        });
      });
    }),
  );
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

const bar = () => document.querySelector<HTMLElement>("[data-bar='e1']")!;
const box = () => `${bar().style.left} ${bar().style.width}`;
function drag(edge: "start" | "end", toX: number) {
  for (const [type, clientX] of [["pointerdown", 0], ["pointermove", toX], ["pointerup", toX]] as const) {
    act(() => {
      bar().querySelector(`[data-handle='${edge}']`)!.dispatchEvent(new MouseEvent(type, { bubbles: true, clientX }));
    });
  }
}

type Own = { startsAt: string | null; endsAt: string | null };
async function mount(own: Own, story?: Own) {
  const epic = { id: "e1", title: "Accounts", description: null, startsAt: own.startsAt ? day(own.startsAt) : null, endsAt: own.endsAt ? day(own.endsAt) : null };
  const stories = story ? [{ id: "s1", title: "Login story", notes: null, startsAt: day(story.startsAt!), endsAt: day(story.endsAt!) }] : [];
  await render({
    url: "/?view=timeline",
    tasks: () => [],
    timeline: { epics: buildTimelineEpics({ epics: [{ ...epic, stories }], tasks: [] }), terms },
    options: {
      ...defaultOptions,
      epics: [{ id: "e1", title: "Accounts", termIds: [], startsAt: epic.startsAt?.toISOString() ?? null, endsAt: epic.endsAt?.toISOString() ?? null }],
    },
  });
}

describe("dragging an epic whose story ends later", () => {
  beforeEach(() => mount({ startsAt: "2026-10-05", endsAt: "2026-10-18" }, { startsAt: "2026-10-12", endsAt: "2026-11-01" }));

  it("saves the dragged start and leaves the epic's own end alone", () => {
    drag("start", 60);
    expect(posts.map((p) => p.body)).toEqual([{ startsAt: "2026-09-14T00:00:00.000Z" }]);
  });

  it("saves both ends when the start goes past the epic's own end", () => {
    drag("start", 580);
    expect(posts.map((p) => p.body)).toEqual([{ startsAt: "2026-10-19T00:00:00.000Z", endsAt: "2026-11-01T00:00:00.000Z" }]);
  });
});

it("saves only the dragged end when the epic has just the other one", async () => {
  await mount({ startsAt: "2026-10-05", endsAt: null }, { startsAt: "2026-10-12", endsAt: "2026-11-01" });
  drag("end", 990);
  expect(Object.keys(posts[0]!.body)).toEqual(["endsAt"]);
});

it("saves the whole bar for an epic with no dates of its own", async () => {
  await mount({ startsAt: null, endsAt: null }, { startsAt: "2026-10-12", endsAt: "2026-11-01" });
  drag("start", 60);
  expect(posts[0]!.body).toEqual({ startsAt: "2026-09-14T00:00:00.000Z", endsAt: "2026-11-01T00:00:00.000Z" });
});

describe("a second drag before the first is saved", () => {
  beforeEach(() => mount({ startsAt: "2026-10-05", endsAt: "2026-10-18" }));

  it("keeps the bar where it was dropped and does not send the old end", () => {
    const before = box();
    drag("end", 850);
    const afterFirst = box();
    expect(afterFirst).not.toBe(before);
    drag("start", 60);
    expect(bar().style.width).not.toBe(afterFirst.split(" ")[1]);
    expect(posts).toHaveLength(2);
    expect(posts[0]!.body).toEqual({ endsAt: expect.any(String) });
    expect(posts[1]!.body).toEqual({ startsAt: "2026-09-14T00:00:00.000Z" });
  });

  it("saves a drag back to where the bar started", () => {
    const before = box();
    drag("end", 850);
    drag("end", 450);
    expect(box()).toBe(before);
    expect(posts.map((p) => p.body.endsAt)).toEqual([expect.any(String), "2026-10-18T00:00:00.000Z"]);
  });

  it("goes back to the loaded dates when the save is refused", async () => {
    const before = box();
    drag("end", 850);
    await posts[0]!.answer(400);
    expect(document.body.textContent).toContain("Not saved");
    expect(box()).toBe(before);
  });

  it("follows the loaded dates again once the save and reload are done", async () => {
    const before = box();
    drag("end", 850);
    await posts[0]!.answer();
    expect(box()).toBe(before);
  });
});

describe("Clear filters on the timeline", () => {
  const button = (text: string) => [...document.querySelectorAll<HTMLElement>("button")].find((b) => b.textContent?.trim() === text) ?? null;
  const cancelled = async (url: string) => {
    const data = boardData();
    data.rollups.epics.e1 = { computed: "Cancelled", override: null, effective: "Cancelled" };
    const epics = buildTimelineEpics({ epics: [{ id: "e1", title: "Accounts", description: null, startsAt: day("2026-10-05"), endsAt: day("2026-10-18"), stories: [] }], tasks: [] });
    await render({ url, data, timeline: { epics, terms } });
  };

  it("is not offered when the only epic is cancelled and no filter is on", async () => {
    await cancelled("/?view=timeline");
    expect(button("Clear filters")).toBeNull();
    expect(button("New epic")).not.toBeNull();
  });

  it("is offered, and works, when a filter is on", async () => {
    await cancelled("/?view=timeline&owner=nobody");
    await click(button("Clear filters"));
    expect(button("Clear filters")).toBeNull();
    expect(button("New epic")).not.toBeNull();
  });
});
