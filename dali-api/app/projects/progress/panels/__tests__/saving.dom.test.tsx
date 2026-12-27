// @vitest-environment jsdom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { createMemoryRouter, RouterProvider } from "react-router";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ToastProvider } from "~/components/ui/toast";
import type { TaskCardModel } from "~/projects/lib/task-board";
import {
  boardData,
  byLabel,
  cleanup,
  click,
  defaultOptions,
  flush,
  pick,
  q,
  render,
  sprints,
  task,
  type,
} from "../../__tests__/harness";
import { useSave } from "../autosave";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
if (!Element.prototype.scrollIntoView) Element.prototype.scrollIntoView = () => {};

const iso = (ms: number) => new Date(ms).toISOString();
type Body = Record<string, unknown>;
type Write = { url: string; method: string; body: Body; answer: (status?: number, data?: unknown) => Promise<void> };

let writes: Write[];
let gets: Record<string, unknown>;

beforeEach(() => {
  writes = [];
  gets = {};
  vi.stubGlobal(
    "fetch",
    vi.fn((url: string, init?: RequestInit) => {
      const method = init?.method ?? "GET";
      if (method === "GET" || url.endsWith("/view")) {
        return Promise.resolve({ ok: true, status: 200, json: async () => gets[url] ?? { comments: [] } } as Response);
      }
      return new Promise<Response>((resolve) => {
        writes.push({
          url,
          method,
          body: init?.body ? (JSON.parse(String(init.body)) as Body) : {},
          answer: async (status = 200, data = { ok: true }) => {
            await act(async () => {
              resolve({ ok: status < 400, status, json: async () => (status < 400 ? data : { error: "Not saved" }) } as Response);
            });
            await flush();
            await flush();
          },
        });
      });
    }),
  );
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

async function press(el: Element, init: KeyboardEventInit = {}) {
  await act(async () => {
    el.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true, ...init }));
  });
}
const toastText = () => document.body.textContent ?? "";
const field = (label: string) => q(`[data-panel-body] [aria-label="${label}"]`);
const panelText = (label: string) => field(label)!.textContent;
const boxes = () => [...document.querySelectorAll<HTMLInputElement>("[data-panel-body] input[type=checkbox]")];
const items = () => boxes().map((b) => `${b.closest("li")!.textContent}${b.checked ? " ✓" : ""}`);
const texts = (w: Write) => (w.body.checklist as { text: string; done: boolean }[]).map((i) => `${i.text}${i.done ? " ✓" : ""}`);

describe("a task's checklist", () => {
  let stored: TaskCardModel;
  const store = (w: Write) => {
    stored = { ...stored, checklist: w.body.checklist as TaskCardModel["checklist"] };
  };
  const open = () => {
    stored = task({ id: "t1", title: "Wire the thing", checklist: [{ text: "First", done: false }] });
    return render({ url: "/?side=task:t1", tasks: () => [stored] });
  };
  async function add(text: string) {
    const box = byLabel<HTMLInputElement>("Add checklist item")!;
    await type(box, text);
    await press(box);
  }

  it("sends the next save only once the first has answered, with every item", async () => {
    await open();
    await add("A");
    await add("B");
    await flush();
    expect(writes.map(texts)).toEqual([["First", "A"]]);
    expect(items()).toEqual(["First", "A", "B"]);
    store(writes[0]!);
    await writes[0]!.answer();
    expect(writes.map(texts)).toEqual([["First", "A"], ["First", "A", "B"]]);
    store(writes[1]!);
    await writes[1]!.answer();
    expect(writes).toHaveLength(2);
    expect(items()).toEqual(["First", "A", "B"]);
  });

  it("skips to the latest list when several changes wait, and no reload drops one", async () => {
    await open();
    await add("A");
    await add("B");
    await click(boxes()[0]!);
    store(writes[0]!);
    await writes[0]!.answer();
    expect(items()).toEqual(["First ✓", "A", "B"]);
    await add("C");
    expect(texts(writes[1]!)).toEqual(["First ✓", "A", "B"]);
    store(writes[1]!);
    await writes[1]!.answer();
    expect(texts(writes[2]!)).toEqual(["First ✓", "A", "B", "C"]);
    store(writes[2]!);
    await writes[2]!.answer();
    expect(writes).toHaveLength(3);
    expect(items()).toEqual(["First ✓", "A", "B", "C"]);
  });

  it("still sends the waiting save after the panel is closed", async () => {
    const { router } = await open();
    await add("A");
    await add("B");
    await act(async () => void (await router.navigate("/")));
    await writes[0]!.answer();
    expect(texts(writes[1]!)).toEqual(["First", "A", "B"]);
  });

  it("puts the stored list back when the save is refused", async () => {
    await open();
    await add("A");
    await writes[0]!.answer(400);
    expect(toastText()).toContain("Not saved");
    expect(items()).toEqual(["First"]);
    await click(boxes()[0]!);
    await writes[1]!.answer(500);
    expect(items()).toEqual(["First"]);
  });

  it("keeps the saved items when only the last save is refused", async () => {
    await open();
    await add("A");
    await add("B");
    store(writes[0]!);
    await writes[0]!.answer();
    await writes[1]!.answer(400);
    expect(items()).toEqual(["First", "A"]);
  });

  it("keeps the list when an earlier save is refused but a later one holds it all", async () => {
    await open();
    await add("A");
    await add("B");
    await writes[0]!.answer(400);
    expect(items()).toEqual(["First", "A", "B"]);
    store(writes[1]!);
    await writes[1]!.answer();
    expect(items()).toEqual(["First", "A", "B"]);
  });

  it("takes a change made elsewhere once nothing is saving", async () => {
    const { router } = await open();
    stored = { ...stored, checklist: [{ text: "Theirs", done: true }] };
    await act(async () => router.revalidate());
    await flush();
    expect(items()).toEqual(["Theirs ✓"]);
  });
});

describe("a task field whose save is refused", () => {
  const options = {
    ...defaultOptions,
    members: [...defaultOptions.members, { id: "u2", name: "Grace Hopper", photoUrl: null, domainId: "d1" }],
    stories: [...defaultOptions.stories, { id: "s2", title: "Reset password", epicId: "e1" }],
  };
  const board = [
    task({ id: "t1", title: "Wire the thing", storyId: "s1", epicId: "e1", assignees: [{ id: "u1", name: "Ada Lovelace" }] }),
    task({ id: "t2", title: "Second task", storyId: "s1", epicId: "e1" }),
  ];

  it.each([
    ["Sprint", "Sprint 7", { sprintStartsOn: iso(sprints[2]!.startsOn) }],
    ["Assignees", "Grace Hopper", { assigneeIds: ["u1", "u2"] }],
    ["Blocked by", "Second task", { dependsOn: ["t2"] }],
    ["Status", "In review", { status: "InReview" }],
  ])("shows the stored %s again", async (label, choice, body) => {
    await render({ url: "/?side=task:t1", options, tasks: board });
    const before = panelText(label);
    await click(field(label));
    const option = [...document.querySelectorAll<HTMLElement>("[role=option]")].find((o) => o.textContent?.includes(choice))!;
    await click(option);
    expect(writes[0]!.body).toEqual(body);
    expect(panelText(label)).not.toBe(before);
    await writes[0]!.answer(400);
    expect(toastText()).toContain("Not saved");
    expect(panelText(label)).toBe(before);
  });
});

describe("a story's Done when list", () => {
  const story = { id: "s1", title: "Login story", notes: null, checklist: [{ text: "Works offline", done: false }], statusOverride: null, epicId: "e1", epicTitle: "Accounts" };
  beforeEach(() => {
    gets["/api/stories/s1"] = story;
  });

  it("unticks again when the save is refused", async () => {
    await render({ url: "/?side=story:s1" });
    await click(boxes()[0]!);
    expect(items()).toEqual(["Works offline ✓"]);
    await writes[0]!.answer(500);
    expect(toastText()).toContain("Not saved");
    expect(items()).toEqual(["Works offline"]);
  });

  it("goes back to the last saved list, not to one that was refused", async () => {
    await render({ url: "/?side=story:s1" });
    const box = byLabel<HTMLInputElement>("Add checklist item")!;
    await type(box, "A");
    await press(box);
    await type(box, "B");
    await press(box);
    expect(writes).toHaveLength(1);
    await writes[0]!.answer(500);
    expect(items()).toEqual(["Works offline", "A", "B"]);
    expect(texts(writes[1]!)).toEqual(["Works offline", "A", "B"]);
    await writes[1]!.answer(500);
    expect(items()).toEqual(["Works offline"]);
  });
});

it("keeps a story item whose save went through when the next one is refused", async () => {
  gets["/api/stories/s1"] = { id: "s1", title: "Login story", notes: null, checklist: [{ text: "Works offline", done: false }], statusOverride: null, epicId: "e1", epicTitle: "Accounts" };
  await render({ url: "/?side=story:s1" });
  await click(boxes()[0]!);
  const box = byLabel<HTMLInputElement>("Add checklist item")!;
  await type(box, "A");
  await press(box);
  await writes[0]!.answer();
  expect(texts(writes[1]!)).toEqual(["Works offline ✓", "A"]);
  await writes[1]!.answer(500);
  expect(items()).toEqual(["Works offline ✓"]);
});

describe("a comment", () => {
  const openComments = async () => {
    await render({ url: "/?side=task:t1" });
    return byLabel<HTMLTextAreaElement>("Write a comment")!;
  };
  const post = () => [...document.querySelectorAll<HTMLElement>("button")].find((b) => b.textContent === "Comment")!;
  const saved = { id: "c1", body: "First thought", createdAt: iso(0), author: { id: "u1", name: "Ada Lovelace", photoUrl: null } };

  it("leaves text typed while the last one is posting", async () => {
    const box = await openComments();
    await type(box, "First thought");
    await click(post());
    await type(box, "Second thought");
    await writes[0]!.answer(200, saved);
    expect(box.value).toBe("Second thought");
  });

  it("empties the box when nothing was typed since", async () => {
    const box = await openComments();
    await type(box, "First thought");
    await click(post());
    await writes[0]!.answer(200, saved);
    expect(box.value).toBe("");
  });
});

describe("Enter while a word is still being composed", () => {
  it.each([
    ["Title", { isComposing: true }],
    ["Add checklist item", { isComposing: true }],
    ["Add checklist item", { keyCode: 229 }],
  ])("does not save %s", async (label, init) => {
    await render({ url: "/?side=task:t1" });
    const box = byLabel<HTMLInputElement>(label)!;
    await type(box, "にほん");
    await press(box, init);
    expect(writes).toEqual([]);
    expect(document.activeElement).toBe(box);
    expect(box.value).toBe("にほん");
    await press(box);
    expect(writes).toHaveLength(1);
  });
});

describe("useSave", () => {
  it("resolves after the page has reloaded", async () => {
    const log: string[] = [];
    let release = () => {};
    let loads = 0;
    function Page() {
      const save = useSave();
      return <button onClick={() => void save("/api/x", "POST").then(() => log.push("saved"))}>go</button>;
    }
    const router = createMemoryRouter(
      [
        {
          path: "/",
          element: (
            <ToastProvider>
              <Page />
            </ToastProvider>
          ),
          loader: () => (++loads === 1 ? null : new Promise<null>((resolve) => (release = () => resolve(null)))),
        },
      ],
      { initialEntries: ["/"] },
    );
    const host = document.createElement("div");
    document.body.appendChild(host);
    const root = createRoot(host);
    await act(async () => root.render(<RouterProvider router={router} />));
    await click(host.querySelector("button"));
    await writes[0]!.answer();
    expect(loads).toBe(2);
    expect(log).toEqual([]);
    await act(async () => release());
    await flush();
    expect(log).toEqual(["saved"]);
    act(() => root.unmount());
  });
});

describe("an open panel after a change made on the board", () => {
  const epics = [
    { id: "e1", title: "Accounts", termIds: [], startsAt: iso(sprints[0]!.startsOn), endsAt: iso(sprints[0]!.endsOn) },
    { id: "e2", title: "Billing", termIds: [] },
  ];
  const label = () => q("[aria-label^='Sprints:']")!.getAttribute("aria-label");

  async function openOn(url: string) {
    const opts = { url, options: { ...defaultOptions, epics }, tasks: () => [task({ id: "t1" })], data: boardData() };
    const { router } = await render(opts);
    return async (next: Partial<typeof defaultOptions>) => {
      opts.options = { ...opts.options, ...next } as typeof opts.options;
      await act(async () => router.revalidate());
      await flush();
      await flush();
    };
  }

  it("shows the epic's new sprints", async () => {
    gets["/api/epics/e1"] = { id: "e1", description: null, statusOverride: null, startsAt: epics[0]!.startsAt, endsAt: epics[0]!.endsAt };
    const reload = await openOn("/?side=epic:e1");
    expect(label()).toBe("Sprints: Sprint 5");
    await reload({ epics: [{ ...epics[0]!, endsAt: iso(sprints[2]!.endsOn) }, epics[1]!] });
    expect(label()).toBe("Sprints: Sprints 5 – 7");
  });

  it("shows that the epic was archived", async () => {
    gets["/api/epics/e1"] = { id: "e1", description: null, statusOverride: null, archivedAt: null };
    const reload = await openOn("/?side=epic:e1");
    expect(toastText()).not.toContain("This epic is archived");
    gets["/api/epics/e1"] = { id: "e1", description: null, statusOverride: null, archivedAt: "2026-11-02T15:00:00.000Z", archivedBy: null };
    await reload({ epics: [{ ...epics[0]!, archived: true }, epics[1]!] });
    expect(toastText()).toContain("This epic is archived");
  });

  it("shows the epic a story was moved to", async () => {
    const detail = { id: "s1", title: "Login story", notes: null, checklist: [], statusOverride: null, epicId: "e1", epicTitle: "Accounts", dependsOn: [], blocks: [] };
    gets["/api/stories/s1"] = detail;
    const reload = await openOn("/?side=story:s1");
    expect(panelText("Part of")).toContain("Accounts");
    gets["/api/stories/s1"] = { ...detail, epicId: "e2", epicTitle: "Billing" };
    await reload({ stories: [{ id: "s1", title: "Login story", epicId: "e2" }] });
    expect(panelText("Part of")).toContain("Billing");
  });
});

describe("taking the sprints off", () => {
  const dates = { startsAt: iso(sprints[0]!.startsOn), endsAt: iso(sprints[1]!.endsOn) };
  const none = { startsAt: null, endsAt: null };
  const noDates = () => [...document.querySelectorAll<HTMLElement>("button")].find((b) => b.textContent === "No dates") ?? null;

  it("clears a story's sprints and falls back to its tasks", async () => {
    gets["/api/stories/s1"] = { id: "s1", title: "Login story", notes: null, checklist: [], statusOverride: null, epicId: "e1", epicTitle: "Accounts", ...dates };
    await render({ url: "/?side=story:s1" });
    expect(q("[aria-label^='Sprints:']")!.textContent).toBe("Sprints 5 – 6");
    await click(q("[aria-label^='Sprints:']"));
    await click(noDates());
    expect(writes[0]).toMatchObject({ url: "/api/stories/s1", method: "POST", body: none });
    expect(q("[aria-label^='Sprints:']")!.textContent).toBe("Sprint 6 to 7");
  });

  it("clears an epic's sprints, and puts them back when that is refused", async () => {
    gets["/api/epics/e1"] = { id: "e1", description: null, statusOverride: null, ...dates };
    await render({ url: "/?side=epic:e1", options: { ...defaultOptions, epics: [{ id: "e1", title: "Accounts", termIds: [], ...dates }] } });
    await click(q("[aria-label^='Sprints:']"));
    await click(noDates());
    expect(writes[0]).toMatchObject({ url: "/api/epics/e1", method: "POST", body: none });
    expect(q("[aria-label^='Sprints:']")!.textContent).toBe("Set sprints");
    await writes[0]!.answer(400);
    expect(q("[aria-label^='Sprints:']")!.textContent).toBe("Sprints 5 – 6");
  });
});

describe("moving a story that has a blocker", () => {
  const options = {
    ...defaultOptions,
    epics: [{ id: "e1", title: "Accounts", termIds: [] }, { id: "e2", title: "Billing", termIds: [] }],
    stories: [
      { id: "s1", title: "Login story", epicId: "e1" },
      { id: "s2", title: "Reset password", epicId: "e1" },
      { id: "s3", title: "Invoices", epicId: "e2" },
    ],
  };
  const blocked = () => q("[data-panel-body=story]")!.querySelectorAll("[data-blocker]");
  beforeEach(async () => {
    gets["/api/stories/s1"] = { id: "s1", title: "Login story", notes: null, checklist: [], statusOverride: null, epicId: "e1", epicTitle: "Accounts", dependsOn: ["s2"], blocks: [] };
    await render({ url: "/?side=story:s1", options });
    expect(blocked()).toHaveLength(1);
    await pick(byLabel("Part of"), "Billing");
  });

  it("sends only the new blocker afterwards", async () => {
    await writes[0]!.answer();
    expect(writes[0]!.body).toEqual({ epicId: "e2" });
    await pick(byLabel("Blocked by"), "Invoices");
    expect(writes[1]!.body).toEqual({ dependsOn: ["s3"] });
  });

  it("puts the old epic and blocker back when the move is refused", async () => {
    await writes[0]!.answer(400);
    expect(panelText("Part of")).toContain("Accounts");
    expect([...blocked()].map((b) => b.textContent)).toEqual(["Reset password"]);
  });
});
