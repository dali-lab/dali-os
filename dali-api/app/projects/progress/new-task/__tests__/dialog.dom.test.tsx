// @vitest-environment jsdom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { RouterProvider, createMemoryRouter } from "react-router";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { boardData, byLabel, click, cleanup, flush, mockFetch, pick, q, render, type, type FetchCall } from "../../__tests__/harness";
import { NEW_TASK_ANYWHERE_EVENT, requestNewTask } from "../events";
import { CREATE_MORE_KEY } from "../NewTaskDialog";
import { NewTaskAnywhere, hrefForChoice, pickerOptions } from "../NewTaskAnywhere";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let calls: FetchCall[];
beforeEach(() => {
  window.localStorage.clear();
  calls = mockFetch();
});
const extraRoots: { unmount: () => void }[] = [];
afterEach(() => {
  act(() => extraRoots.splice(0).forEach((r) => r.unmount()));
  cleanup();
  vi.unstubAllGlobals();
});

const dialog = () => q("[role=dialog]");
const title = () => byLabel<HTMLInputElement>("Task title")!;
const creates = () => calls.filter((c) => c.method === "POST" && c.url === "/api/projects/p1/tasks");
const openDialog = async () => {
  await act(async () => requestNewTask());
  await flush();
};
const press = async (el: Element, init: KeyboardEventInit) => {
  await act(async () => {
    el.dispatchEvent(new KeyboardEvent("keydown", { bubbles: true, cancelable: true, ...init }));
  });
  await flush();
};

describe("New task dialog", () => {
  it("opens from the shortcut event with the crumb, footer and inherited chips", async () => {
    await render({});
    expect(dialog()).toBeNull();
    await openDialog();
    expect(dialog()!.textContent).toContain("New task");
    expect(dialog()!.textContent).not.toContain("Filled in from where you started");
    expect(dialog()!.textContent).toContain("Ada (you)");
    expect(dialog()!.textContent).toContain("Create more tasks");
    expect(byLabel("Status")).not.toBeNull();
  });

  it("labels the deadline chip with the due date and no Deadline prefix", async () => {
    await render({});
    await openDialog();
    const chip = [...document.querySelectorAll<HTMLElement>("[role=dialog] button")].find((b) => /^Due /.test(b.textContent ?? ""));
    expect(chip).toBeDefined();
    expect(chip!.textContent).toMatch(/^Due [A-Z][a-z]{2}, [A-Z][a-z]{2} \d{1,2}$/);
    expect(chip!.getAttribute("aria-label")).toBe(chip!.textContent);
    expect(dialog()!.textContent).not.toContain("Deadline:");
  });

  it("shows the project name in the crumb", async () => {
    await render({});
    await openDialog();
    const crumb = q("#new-task-crumb")!;
    expect(crumb.textContent).toBe("DalimapNew task");
    expect(crumb.firstElementChild!.textContent).toBe("Dalimap");
  });

  it("marks the title as required until one is typed", async () => {
    await render({});
    await openDialog();
    expect(title().getAttribute("aria-required")).toBe("true");
    expect(q("[data-testid=title-required]")!.textContent).toBe("*");
    await type(title(), "Ship it");
    expect(q("[data-testid=title-required]")).toBeNull();
  });

  it("renders every property chip in the design's shape", async () => {
    await render({});
    await openDialog();
    expect(byLabel("Status")!.textContent).toBe("To do");
    expect(byLabel("Status")!.querySelector("svg")).toBeNull();
    expect(q("[role=dialog] [aria-label=Sprint]")!.textContent).toMatch(/^Sprint \d+$/);
    expect(byLabel("Assignee")!.textContent).toBe("AL" + "Ada (you)");
    expect(byLabel("Epic")!.textContent).toBe("No epic");
    expect(byLabel("Story")!.textContent).toBe("No story");
    expect(dialog()!.textContent).toContain("Create task");
    expect(dialog()!.textContent).toMatch(/⌘↵|Ctrl\+Enter/);
  });

  it("shows each status's color dot in the Status menu", async () => {
    await render({});
    await openDialog();
    await click(byLabel("Status"));
    const options = [...document.querySelectorAll("[role=option]")];
    expect(options.map((o) => o.textContent)).toEqual(["Backlog", "To do", "In progress", "In review", "Done", "Cancelled"]);
    for (const o of options) expect(o.querySelector("span.rounded-full")).not.toBeNull();
  });

  it("shows member photos on the assignee chip and in its menu", async () => {
    const data = boardData();
    data.members = [{ id: "u1", name: "Ada Lovelace", photoUrl: "https://example.edu/ada.png" }];
    await render({ data });
    await openDialog();
    expect(byLabel("Assignee")!.querySelector("img")!.getAttribute("src")).toBe("https://example.edu/ada.png");
    await click(byLabel("Assignee"));
    const option = [...document.querySelectorAll("[role=option]")].find((o) => o.textContent?.includes("Ada Lovelace (you)"));
    expect(option!.querySelector("img")!.getAttribute("src")).toBe("https://example.edu/ada.png");
  });

  it("falls back to initials in the assignee menu without a photo", async () => {
    await render({});
    await openDialog();
    await click(byLabel("Assignee"));
    const option = [...document.querySelectorAll("[role=option]")].find((o) => o.textContent?.includes("Ada Lovelace (you)"));
    expect(option!.querySelector("[aria-label='Ada Lovelace']")!.textContent).toBe("AL");
  });

  it("keeps the title and description free of the global field background", async () => {
    await render({});
    await openDialog();
    expect(title().className).toContain("os-input--bare");
    expect(byLabel("Description")!.className).toContain("bg-transparent");
  });

  it("claims the shortcut on a board so the project picker stays closed", async () => {
    await render({});
    const anywhere = vi.fn();
    window.addEventListener(NEW_TASK_ANYWHERE_EVENT, anywhere);
    await openDialog();
    window.removeEventListener(NEW_TASK_ANYWHERE_EVENT, anywhere);
    expect(anywhere).not.toHaveBeenCalled();
  });

  it("passes the shortcut on when the viewer cannot edit", async () => {
    await render({ canEdit: false });
    const anywhere = vi.fn();
    window.addEventListener(NEW_TASK_ANYWHERE_EVENT, anywhere);
    await openDialog();
    window.removeEventListener(NEW_TASK_ANYWHERE_EVENT, anywhere);
    expect(dialog()).toBeNull();
    expect(anywhere).toHaveBeenCalledTimes(1);
  });

  it("opens from ?new=1 and removes the parameter", async () => {
    const { router } = await render({ url: "/?new=1&view=list" });
    expect(dialog()).not.toBeNull();
    expect(router.state.location.search).toBe("?view=list");
  });

  it("disables Create task until there is a title", async () => {
    await render({});
    await openDialog();
    const create = [...document.querySelectorAll<HTMLButtonElement>("button")].find((b) => b.textContent?.startsWith("Create task"))!;
    expect(create.disabled).toBe(true);
    await type(title(), "Ship it");
    expect(create.disabled).toBe(false);
  });

  it("creates the task when Enter is pressed in the title and closes", async () => {
    await render({});
    await openDialog();
    await type(title(), "  Ship it ");
    await press(title(), { key: "Enter" });
    expect(creates()).toHaveLength(1);
    expect(creates()[0]!.body).toMatchObject({ title: "Ship it", status: "Todo" });
    expect(creates()[0]!.body).not.toHaveProperty("dueAt");
    expect(creates()[0]!.body).toMatchObject({ assigneeIds: ["u1"] });
    expect(calls.find((c) => c.method === "PATCH")).toEqual({ url: "/api/tasks/new1", method: "PATCH", body: { domainId: "d1" } });
    expect(dialog()).toBeNull();
  });

  it("does not create on Enter with an empty title or on Shift+Enter", async () => {
    await render({});
    await openDialog();
    await press(title(), { key: "Enter" });
    await type(title(), "x");
    await press(title(), { key: "Enter", shiftKey: true });
    expect(creates()).toHaveLength(0);
  });

  it("creates with Cmd+Enter from the description", async () => {
    await render({});
    await openDialog();
    await type(title(), "From description");
    const desc = byLabel<HTMLTextAreaElement>("Description")!;
    await type(desc, "Details");
    await press(desc, { key: "Enter", metaKey: true });
    expect(creates()).toHaveLength(1);
    expect(creates()[0]!.body).toMatchObject({ title: "From description", description: "Details" });
  });

  it("keeps the dialog open and the chips with Create more tasks, clearing the title", async () => {
    await render({});
    await openDialog();
    const toggle = q<HTMLInputElement>("[role=dialog] input[role=switch]")!;
    await click(toggle);
    expect(window.localStorage.getItem(CREATE_MORE_KEY)).toBe("1");
    await pick(byLabel("Status"), "In progress");
    await type(title(), "One");
    await press(title(), { key: "Enter" });
    expect(dialog()).not.toBeNull();
    expect(title().value).toBe("");
    await type(title(), "Two");
    await press(title(), { key: "Enter" });
    expect(creates().map((c) => (c.body as { title: string; status: string }).status)).toEqual(["InProgress", "InProgress"]);
  });

  it("remembers Create more tasks for the next time", async () => {
    window.localStorage.setItem(CREATE_MORE_KEY, "1");
    await render({});
    await openDialog();
    expect(q<HTMLInputElement>("[role=dialog] input[role=switch]")!.checked).toBe(true);
  });

  it("asks before discarding a typed title", async () => {
    await render({});
    await openDialog();
    await type(title(), "Unsaved");
    await press(dialog()!.parentElement ?? document.body, { key: "Escape" });
    expect(document.body.textContent).toContain("Discard this task?");
  });

  it("sends no deadline and a null sprint for Backlog", async () => {
    await render({});
    await openDialog();
    await pick(byLabel("Status"), "Backlog");
    expect(q("[role=dialog] [aria-label^='Due ']")).toBeNull();
    await type(title(), "Someday");
    await press(title(), { key: "Enter" });
    expect(creates()[0]!.body).toMatchObject({ status: "Backlog", sprintStartsOn: null });
  });

  it("shows the parent and domain on a project board and hides them on the Core board", async () => {
    await render({});
    await openDialog();
    expect(byLabel("Epic")).not.toBeNull();
    const more = [...document.querySelectorAll<HTMLElement>("[role=dialog] button")].find((b) => b.textContent?.trim() === "More")!;
    await click(more);
    expect(byLabel("Domain")).not.toBeNull();
    cleanup();

    await render({ kind: "CoreBoard" });
    await openDialog();
    expect(byLabel("Epic")).toBeNull();
    await click([...document.querySelectorAll<HTMLElement>("[role=dialog] button")].find((b) => b.textContent?.trim() === "More")!);
    expect(byLabel("Domain")).toBeNull();
    expect(dialog()!.textContent).toContain("Core taskboard");
    await type(title(), "Core work");
    await press(title(), { key: "Enter" });
    expect(creates()[0]!.body).toMatchObject({ title: "Core work", assigneeIds: ["u1"] });
    expect(calls.find((c) => c.method === "PATCH")).toBeUndefined();
  });

  it("selects an existing story directly and clears it when the epic is removed", async () => {
    await render({});
    await openDialog();
    await pick(byLabel("Story"), "Login story");
    expect(byLabel("Epic")!.textContent).toContain("Accounts");
    await pick(byLabel("Epic"), "No epic");
    expect(byLabel("Story")!.textContent).toBe("No story");
    await type(title(), "Independent");
    await press(title(), { key: "Enter" });
    expect(creates()[0].body).not.toHaveProperty("storyId");
    expect(creates()[0].body).not.toHaveProperty("epicId");
  });

  it("keeps the task draft while creating both parents without leaving the board", async () => {
    calls = mockFetch({
      "POST /api/projects/p1/epics": { id: "new-epic" },
      "POST /api/epics/new-epic/stories": { id: "new-story" },
    });
    await render({});
    await openDialog();
    await type(title(), "Design the sign-in screen");
    await pick(byLabel("Epic"), "+ New epic");
    await type(byLabel<HTMLInputElement>("Epic title")!, "Accounts");
    const button = (text: string) => [...dialog()!.querySelectorAll("button")].find((b) => b.textContent === text)!;
    await click(button("Create & add story"));
    expect(byLabel("Epic")!.textContent).toBe("Accounts");
    await type(byLabel<HTMLInputElement>("Story title")!, "Sign in with email");
    await click(button("Create & add task"));
    expect(title().value).toBe("Design the sign-in screen");
    expect(byLabel("Story")!.textContent).toContain("Sign in with email");
    await press(title(), { key: "Enter" });
    expect(creates()[0].body).toMatchObject({ epicId: "new-epic", storyId: "new-story" });
    expect(dialog()).toBeNull();
  });

  it("requires an epic before saving a story", async () => {
    await render({});
    await openDialog();
    await pick(byLabel("Story"), "+ New story");
    const story = byLabel<HTMLInputElement>("Story title")!;
    await type(story, "Sign in");
    await press(story, { key: "Enter" });
    expect(calls.filter((c) => c.method === "POST")).toHaveLength(0);
    await pick(byLabel("Epic"), "Accounts");
    await press(story, { key: "Enter" });
    expect(calls.find((c) => c.method === "POST")).toMatchObject({ url: "/api/epics/e1/stories", body: { title: "Sign in" } });
  });

  it("seeds the epic from the epic panel's Add task", async () => {
    await render({ url: "/?side=epic:e1" });
    await click([...document.querySelectorAll<HTMLElement>("[data-panel-body=epic] button")].find((b) => b.textContent?.includes("Add task"))!);
    const parent = q<HTMLInputElement>("[role=dialog] [aria-label='Epic']")!;
    expect((parent.value ?? "") + parent.textContent).toContain("Accounts");
  });

  it("files the new task under the story of the open task panel", async () => {
    await render({ url: "/?side=task:t1" });
    await openDialog();
    await type(title(), "Sibling");
    await press(title(), { key: "Enter" });
    expect(creates()[0]!.body).toMatchObject({ storyId: "s1", epicId: "e1" });
  });
});

describe("NewTaskAnywhere project picker", () => {
  async function mountAnywhere(response: unknown, ok = true) {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => ({ ok, status: ok ? 200 : 500, json: async () => response }) as Response),
    );
    const router = createMemoryRouter(
      [
        {
          path: "*",
          element: (
            <NewTaskAnywhere />
          ),
        },
      ],
      { initialEntries: ["/home"] },
    );
    const host = document.createElement("div");
    document.body.appendChild(host);
    const root = createRoot(host);
    await act(async () => root.render(<RouterProvider router={router} />));
    extraRoots.push(root);
    return { router, root, host };
  }
  const fire = async () => {
    await act(async () => requestNewTask());
    await flush();
    await flush();
  };

  it("lists the projects and sends the pick to that board with the dialog requested", async () => {
    const { router } = await mountAnywhere({ projects: [{ id: "p7", name: "Dali OS" }], core: false });
    await fire();
    expect(dialog()!.textContent).toContain("Choose where the task goes.");
    await pick(byLabel("Project"), "Dali OS");
    expect(router.state.location.pathname + router.state.location.search).toBe("/projects/p7?tab=progress&new=1");
  });

  it("offers the Core taskboard to Core members", async () => {
    const { router } = await mountAnywhere({ projects: [{ id: "p7", name: "Dali OS" }], core: true });
    await fire();
    await pick(byLabel("Project"), "Core taskboard");
    expect(router.state.location.pathname + router.state.location.search).toBe("/core?new=1");
  });

  it("explains an empty list and a failed load", async () => {
    await mountAnywhere({ projects: [], core: false });
    await fire();
    expect(dialog()!.textContent).toContain("You are not on a project yet.");
    act(() => extraRoots.splice(0).forEach((r) => r.unmount()));
    cleanup();
    await mountAnywhere({}, false);
    await fire();
    expect(dialog()!.textContent).toContain("Projects could not be loaded.");
  });

  it("builds the options and links", () => {
    expect(pickerOptions({ projects: [{ id: "a", name: "A" }], core: true })).toEqual([
      { value: "core", label: "Core taskboard" },
      { value: "a", label: "A" },
    ]);
    expect(hrefForChoice("a")).toBe("/projects/a?tab=progress&new=1");
  });
});
