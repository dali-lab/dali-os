// @vitest-environment jsdom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { Outlet, RouterProvider, createMemoryRouter, useLoaderData } from "react-router";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { TaskBoardOptions } from "~/projects/lib/task-board";
import { boardData, byLabel, cleanup, click, defaultOptions, defaultTasks, flush, mockFetch, q, render, sprints, type, type FetchCall } from "../../__tests__/harness";
import { DialogProvider } from "~/components/ui/dialog";
import { ToastProvider } from "~/components/ui/toast";
import { ProgressTab } from "../../ProgressTab";
import { createMoreKey } from "../CreateDialog";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const OPTIONS: TaskBoardOptions = {
  ...defaultOptions,
  epics: [
    { id: "e1", title: "Accounts", termIds: [] },
    { id: "e2", title: "Search", termIds: [] },
    { id: "e3", title: "Old", termIds: [], archived: true },
  ],
};

const iso = (ms: number) => new Date(ms).toISOString();
let calls: FetchCall[];
beforeEach(() => {
  window.localStorage.clear();
  calls = mockFetch();
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const writes = () => calls.filter((c) => c.method === "POST");
const button = (text: string) => [...document.querySelectorAll<HTMLElement>("button")].find((b) => b.textContent?.trim().startsWith(text))!;
const createButton = (kind: string) => button(`Create ${kind}`) as HTMLButtonElement;
const epicChip = () => q<HTMLElement>('[role=dialog] button[aria-label="Epic"]');
const chip = () => q<HTMLElement>('[role=dialog] button[aria-label^="Sprints:"]')!;

async function keydown(el: EventTarget, init: KeyboardEventInit) {
  await act(async () => {
    el.dispatchEvent(new KeyboardEvent("keydown", { bubbles: true, cancelable: true, ...init }));
  });
  await flush();
}

async function openDialog(kind: "story" | "epic", opts: Parameters<typeof render>[0] = {}) {
  const view = await render({ options: OPTIONS, tasks: [], ...opts });
  await keydown(document.body, { key: kind === "story" ? "S" : "E", shiftKey: true });
  return view;
}

describe("New story dialog", () => {
  it("waits for an epic when none is known", async () => {
    await openDialog("story");
    expect(epicChip()!.textContent).toBe("Pick an epic");
    await type(byLabel<HTMLInputElement>("Story name")!, "Filters");
    expect(createButton("story").disabled).toBe(true);
    await keydown(byLabel("Story name")!, { key: "Enter" });
    expect(writes()).toEqual([]);
  });

  it("creates in the epic that was picked, offering only open ones", async () => {
    await openDialog("story");
    await type(byLabel<HTMLInputElement>("Story name")!, "Filters");
    await click(epicChip());
    expect([...document.querySelectorAll("[role=option]")].map((o) => o.textContent)).toEqual(["Accounts", "Search"]);
    await click([...document.querySelectorAll("[role=option]")].find((o) => o.textContent === "Search")!);
    await click(createButton("story"));
    expect(writes()).toEqual([{ url: "/api/epics/e2/stories", method: "POST", body: { title: "Filters" } }]);
    expect(q("[role=dialog]")).toBeNull();
  });

  it.each(["epic:e1", "story:s1", "task:t1"])("fills in the epic from the open %s", async (side) => {
    await openDialog("story", { url: `/?side=${side}`, tasks: defaultTasks });
    expect(epicChip()!.textContent).toBe("Accounts");
  });

  it("fills in the only epic", async () => {
    await openDialog("story", { options: { ...OPTIONS, epics: [OPTIONS.epics[1]!, OPTIONS.epics[2]!] } });
    expect(epicChip()!.textContent).toBe("Search");
  });

  it("sends the description and sprints", async () => {
    await openDialog("story", { url: "/?side=epic:e1" });
    await type(byLabel<HTMLInputElement>("Story name")!, " Reset password ");
    await type(q<HTMLTextAreaElement>('[role=dialog] textarea[aria-label="Description"]')!, " As a member ");
    await click(chip());
    await click(button("This sprint"));
    await click(createButton("story"));
    expect(writes()[0]!.body).toEqual({
      title: "Reset password",
      notes: "As a member",
      startsAt: iso(sprints[1]!.startsOn),
      endsAt: iso(sprints[1]!.endsOn),
    });
  });

  it("can take the sprints off again, and put them back", async () => {
    await openDialog("story", { url: "/?side=epic:e1" });
    expect(chip().textContent).toBe("No dates");
    await click(chip());
    await click(button("This sprint"));
    expect(chip().textContent).toBe("Sprint 6");
    await click(chip());
    await click(button("No dates"));
    expect(chip().textContent).toBe("No dates");
    await click(chip());
    await click(button("This sprint"));
    expect(chip().textContent).toBe("Sprint 6");
  });

  it("keeps the epic and clears the name with Create more stories", async () => {
    await openDialog("story", { url: "/?side=epic:e1" });
    await click(q("[role=dialog] input[role=switch]"));
    expect(window.localStorage.getItem(createMoreKey("story"))).toBe("1");
    expect(window.localStorage.getItem(createMoreKey("task"))).toBeNull();
    await type(byLabel<HTMLInputElement>("Story name")!, "One");
    await keydown(byLabel("Story name")!, { key: "Enter" });
    expect(byLabel<HTMLInputElement>("Story name")!.value).toBe("");
    expect(document.activeElement).toBe(byLabel("Story name"));
    expect(epicChip()!.textContent).toBe("Accounts");
  });

  it("offers to open the story it made", async () => {
    const { router } = await openDialog("story", { url: "/?side=epic:e1" });
    await type(byLabel<HTMLInputElement>("Story name")!, "One");
    await keydown(byLabel("Story name")!, { key: "Enter", metaKey: true });
    await click(button("Open"));
    expect(new URLSearchParams(router.state.location.search).get("side")).toBe("story:new1");
  });

  it("opens it where the board is now, not where it was when it was made", async () => {
    const { router } = await openDialog("epic", { url: "/?view=list" });
    await type(byLabel<HTMLInputElement>("Epic name")!, "One");
    await click(createButton("epic"));
    for (const search of ["?view=outline", "?view=outline&owner=u1"]) {
      await act(async () => void (await router.navigate(`/${search}`)));
      await flush();
    }
    await click(button("Open"));
    expect(Object.fromEntries(new URLSearchParams(router.state.location.search))).toEqual({ view: "outline", owner: "u1", side: "epic:new1" });
  });

  it("goes to the project when its board is no longer on screen", async () => {
    let router!: ReturnType<typeof createMemoryRouter>;
    const element = (
      <ToastProvider>
        <DialogProvider>
          <Outlet />
        </DialogProvider>
      </ToastProvider>
    );
    router = createMemoryRouter(
      [
        {
          element,
          children: [
            {
              path: "/projects/:id",
              element: <ProgressTab data={boardData()} tasks={[]} options={OPTIONS} canEdit currentUserId="u1" currentUserName="Ada" timeline={null} />,
            },
            { path: "/home", element: <p>Home</p> },
          ],
        },
      ],
      { initialEntries: ["/projects/p1?tab=progress"] },
    );
    const host = document.createElement("div");
    document.body.appendChild(host);
    const root = createRoot(host);
    await act(async () => root.render(<RouterProvider router={router} />));
    await keydown(document.body, { key: "E", shiftKey: true });
    await type(byLabel<HTMLInputElement>("Epic name")!, "One");
    await click(createButton("epic"));
    await act(async () => void (await router.navigate("/home")));
    await click(button("Open"));
    expect(router.state.location.pathname + router.state.location.search).toBe("/projects/p1?tab=progress&side=epic:new1");
    act(() => root.unmount());
  });

  it("does not create with the Enter that accepts a composed word", async () => {
    await openDialog("epic");
    const name = byLabel<HTMLInputElement>("Epic name")!;
    await type(name, "にほん");
    await keydown(name, { key: "Enter", isComposing: true });
    expect(writes()).toEqual([]);
    await keydown(name, { key: "Enter" });
    expect(writes()).toHaveLength(1);
  });

  it("asks before throwing away a name", async () => {
    await openDialog("story");
    await type(byLabel<HTMLInputElement>("Story name")!, "One");
    await click(byLabel("Close"));
    expect(document.body.textContent).toContain("Discard “One”?");
    expect(byLabel("Story name")).not.toBeNull();
  });

  it("keeps what was typed when saving fails", async () => {
    await openDialog("story", { url: "/?side=epic:e1" });
    vi.stubGlobal("fetch", vi.fn(async () => ({ ok: false, status: 400, json: async () => ({ error: "This epic is archived" }) })));
    await type(byLabel<HTMLInputElement>("Story name")!, "One");
    await click(createButton("story"));
    expect(byLabel<HTMLInputElement>("Story name")!.value).toBe("One");
    expect(document.body.textContent).toContain("This epic is archived");
  });

  it("starts an epic when the project has none to put a story in", async () => {
    await openDialog("story", { options: { ...OPTIONS, epics: [OPTIONS.epics[2]!], stories: [] } });
    expect(byLabel("Story name")).toBeNull();
    expect(byLabel("Epic name")).not.toBeNull();
  });
});

describe("New epic dialog", () => {
  it("shows the two sprints it will run for and sends them with the outcome", async () => {
    await openDialog("epic");
    expect(epicChip()).toBeNull();
    expect(chip().textContent).toBe("Sprints 6 – 7");
    await type(byLabel<HTMLInputElement>("Epic name")!, "Payments");
    await type(q<HTMLTextAreaElement>('[role=dialog] textarea[aria-label="Outcome"]')!, "Members get paid on time");
    await click(createButton("epic"));
    expect(writes()).toEqual([
      {
        url: "/api/projects/p1/epics",
        method: "POST",
        body: {
          title: "Payments",
          description: "Members get paid on time",
          startsAt: iso(sprints[1]!.startsOn),
          endsAt: iso(sprints[2]!.endsOn),
        },
      },
    ]);
  });

  it("sends empty dates when the sprints are taken off, so the server doesn't fill them in", async () => {
    await openDialog("epic");
    await click(chip());
    await click(button("No dates"));
    await type(byLabel<HTMLInputElement>("Epic name")!, "Someday");
    await click(createButton("epic"));
    expect(writes()[0]!.body).toEqual({ title: "Someday", startsAt: null, endsAt: null });
  });

  it("has no sprint chip and leaves dates to the server on a board without sprints", async () => {
    await openDialog("epic", { data: { ...boardData(), terms: [] } });
    expect(chip()).toBeNull();
    await type(byLabel<HTMLInputElement>("Epic name")!, "Payments");
    await click(createButton("epic"));
    expect(writes()[0]!.body).toEqual({ title: "Payments" });
  });
});

describe("Create & add", () => {
  let router!: ReturnType<typeof createMemoryRouter>;
  let root: ReturnType<typeof createRoot> | null = null;
  let options: TaskBoardOptions;
  let release: (() => void) | null;

  afterEach(() => {
    act(() => root?.unmount());
    root = null;
  });

  async function board() {
    options = { ...OPTIONS, stories: [] };
    release = null;
    function Board() {
      const loaded = useLoaderData() as TaskBoardOptions;
      return (
        <ToastProvider>
          <DialogProvider>
            <ProgressTab data={boardData()} tasks={[]} options={loaded} canEdit currentUserId="u1" currentUserName="Ada" timeline={null} />
          </DialogProvider>
        </ToastProvider>
      );
    }
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string, init?: RequestInit) => {
        const method = init?.method ?? "GET";
        const body = init?.body ? JSON.parse(String(init.body)) : undefined;
        calls.push({ url, method, body });
        if (method !== "POST") return Response.json({ ok: true });
        if (url === "/api/projects/p1/epics") options = { ...options, epics: [...options.epics, { id: "newEpic", title: body.title, termIds: [] }] };
        if (url === "/api/epics/newEpic/stories") options = { ...options, stories: [{ id: "newStory", title: body.title, epicId: "newEpic" }] };
        return Response.json({ ok: true, id: url.endsWith("stories") ? "newStory" : "newEpic" });
      }),
    );
    let first = true;
    router = createMemoryRouter([
      {
        path: "/",
        Component: Board,
        HydrateFallback: () => null,
        loader: async () => {
          if (!first && holdRefresh) await new Promise<void>((r) => (release = r));
          first = false;
          return options;
        },
      },
    ]);
    const host = document.createElement("div");
    document.body.appendChild(host);
    root = createRoot(host);
    await act(async () => root!.render(<RouterProvider router={router} />));
    await flush();
    await keydown(document.body, { key: "E", shiftKey: true });
  }
  let holdRefresh = false;
  beforeEach(() => {
    holdRefresh = false;
  });
  const addNext = { key: "Enter", metaKey: true, shiftKey: true };

  it("goes from an epic to a story to a task, each filed under the last", async () => {
    await board();
    await type(byLabel<HTMLInputElement>("Epic name")!, "Partner updates");
    await click(button("Create & add story"));
    await flush();
    expect(epicChip()!.textContent).toBe("Partner updates");
    expect(document.activeElement).toBe(byLabel("Story name"));

    await type(byLabel<HTMLInputElement>("Story name")!, "Weekly summary");
    await click(button("Create & add task"));
    await flush();
    expect(byLabel("Part of")!.textContent).toContain("Weekly summary");
    expect(document.activeElement).toBe(byLabel("Task title"));
    expect(button("Create & add")).toBeUndefined();

    await type(byLabel<HTMLInputElement>("Task title")!, "Draft it");
    await keydown(byLabel("Task title")!, addNext);
    expect(writes().map((w) => w.url)).toEqual(["/api/projects/p1/epics", "/api/epics/newEpic/stories", "/api/projects/p1/tasks"]);
    expect(writes()[2]!.body).toMatchObject({ epicId: "newEpic", storyId: "newStory" });
    expect(q("[role=dialog]")).toBeNull();
  });

  it("does the same with Cmd+Shift+Enter from the description, once", async () => {
    await board();
    await type(byLabel<HTMLInputElement>("Epic name")!, "Partner updates");
    const outcome = q<HTMLTextAreaElement>('[role=dialog] textarea[aria-label="Outcome"]')!;
    await keydown(outcome, addNext);
    await flush();
    expect(writes()).toHaveLength(1);
    expect(byLabel("Story name")).not.toBeNull();
  });

  it("moves on even when Create more is on", async () => {
    window.localStorage.setItem(createMoreKey("epic"), "1");
    await board();
    await type(byLabel<HTMLInputElement>("Epic name")!, "Partner updates");
    await keydown(byLabel("Epic name")!, addNext);
    await flush();
    expect(byLabel("Story name")).not.toBeNull();
  });

  it("needs a name first", async () => {
    await board();
    expect((button("Create & add story") as HTMLButtonElement).disabled).toBe(true);
    await keydown(byLabel("Epic name")!, addNext);
    expect(writes()).toEqual([]);
  });

  it("stays put with what was typed when saving fails", async () => {
    await board();
    vi.stubGlobal("fetch", vi.fn(async () => Response.json({ error: "Nope" }, { status: 400 })));
    await type(byLabel<HTMLInputElement>("Epic name")!, "Partner updates");
    await click(button("Create & add story"));
    expect(byLabel<HTMLInputElement>("Epic name")!.value).toBe("Partner updates");
    expect((button("Create & add story") as HTMLButtonElement).disabled).toBe(false);
  });

  it("can't save twice while the board refreshes, and stays closed if closed meanwhile", async () => {
    holdRefresh = true;
    await board();
    await type(byLabel<HTMLInputElement>("Epic name")!, "Partner updates");
    await click(button("Create & add story"));
    await click(button("Create & add story"));
    await keydown(byLabel("Epic name")!, { key: "Enter" });
    expect(writes()).toHaveLength(1);
    await click(byLabel("Close"));
    await click(button("Discard"));
    await act(async () => release!());
    await flush();
    expect(q("[role=dialog]")).toBeNull();
  });
});
