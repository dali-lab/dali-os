// @vitest-environment jsdom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { RouterProvider, createMemoryRouter } from "react-router";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { boardData, byLabel, click, cleanup, defaultOptions, flush, mockFetch, pick, q, render, task, type, type FetchCall } from "../../__tests__/harness";
import { NEW_TASK_ANYWHERE_EVENT, requestNewTask } from "../events";
import { createMoreKey } from "../CreateDialog";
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
    expect(byLabel("Assignee")!.textContent).toBe("A" + "Ada (you)");
    expect(byLabel("Part of")!.textContent).toBe("Part of");
    expect(byLabel("Part of")!.querySelector("svg")).toBeNull();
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
    expect(option!.querySelector("[aria-label='Ada Lovelace']")!.textContent).toBe("A");
  });

  it("keeps the title and description free of the global field background", async () => {
    await render({});
    await openDialog();
    expect(title().className).toContain("os-input--bare");
    expect(byLabel("Description")!.className).toContain("os-input--bare");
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
    expect(window.localStorage.getItem(createMoreKey("task"))).toBe("1");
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
    window.localStorage.setItem(createMoreKey("task"), "1");
    await render({});
    await openDialog();
    expect(q<HTMLInputElement>("[role=dialog] input[role=switch]")!.checked).toBe(true);
  });

  it("asks before discarding a typed title", async () => {
    await render({});
    await openDialog();
    await type(title(), "Unsaved");
    await press(dialog()!.parentElement ?? document.body, { key: "Escape" });
    expect(document.body.textContent).toContain("Discard “Unsaved”?");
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

  it("searches the Part of picker and lists epics with their stories under them", async () => {
    await render({});
    await openDialog();
    await click(byLabel("Part of"));
    const rows = () => [...document.querySelectorAll("[role=option]")].map((o) => o.textContent);
    expect(rows()).toEqual(["None", "AccountsEpic", "Login story"]);
    await type(q<HTMLInputElement>("input[aria-label='Search epics and stories']")!, "login");
    expect(rows()).toEqual(["Login storyStory in Accounts"]);
  });

  it("lists this sprint and next sprint before No sprint", async () => {
    await render({});
    await openDialog();
    await click(q("[role=dialog] [aria-label=Sprint]"));
    const rows = [...document.querySelectorAll("[role=option]")].map((o) => o.textContent);
    expect(rows.slice(0, 3)).toEqual(["This sprintSprint 6 · Nov 2 – Nov 8", "Next sprintSprint 7 · Nov 9 – Nov 15", "No sprint"]);
  });

  it("puts open tasks from the chosen story first in Blocked by and hides finished ones", async () => {
    const tasks = [
      task({ id: "a", title: "Elsewhere" }),
      task({ id: "b", title: "In the story", storyId: "s1", epicId: "e1" }),
      task({ id: "c", title: "Finished", storyId: "s1", epicId: "e1", status: "Done" }),
    ];
    await render({ tasks });
    await openDialog();
    await pick(byLabel("Part of"), "Login story");
    await click([...document.querySelectorAll<HTMLElement>("[role=dialog] button")].find((b) => b.textContent?.trim() === "More")!);
    await click(byLabel("Blocked by"));
    expect([...document.querySelectorAll("[role=option]")].map((o) => o.textContent)).toEqual(["In the storyIn this story", "Elsewhere"]);
  });

  it("shows the parent and domain on a project board and hides them on the Core board", async () => {
    await render({});
    await openDialog();
    expect(byLabel("Part of")).not.toBeNull();
    const more = [...document.querySelectorAll<HTMLElement>("[role=dialog] button")].find((b) => b.textContent?.trim() === "More")!;
    await click(more);
    expect(byLabel("Domain")).not.toBeNull();
    cleanup();

    await render({ kind: "CoreBoard" });
    await openDialog();
    expect(byLabel("Part of")).toBeNull();
    await click([...document.querySelectorAll<HTMLElement>("[role=dialog] button")].find((b) => b.textContent?.trim() === "More")!);
    expect(byLabel("Domain")).toBeNull();
    expect(dialog()!.textContent).toContain("Core taskboard");
    await type(title(), "Core work");
    await press(title(), { key: "Enter" });
    expect(creates()[0]!.body).toMatchObject({ title: "Core work", assigneeIds: ["u1"] });
    expect(calls.find((c) => c.method === "PATCH")).toBeUndefined();
  });

  it("hides the parent, domain, sprint and GitHub fields on the Education board and shows the offering", async () => {
    const options = { ...defaultOptions, repoUrls: ["dali-lab/x"], offerings: [] };
    await render({ kind: "EducationBoard", options });
    await openDialog();
    await click([...document.querySelectorAll<HTMLElement>("[role=dialog] button")].find((b) => b.textContent?.trim() === "More")!);
    expect(byLabel("Offering")).not.toBeNull();
    for (const label of ["Part of", "Domain", "GitHub repository"]) expect(byLabel(label)).toBeNull();
    expect(q("[role=dialog] [aria-label=Sprint]")).toBeNull();
  });

  it("seeds the epic from the epic panel's Add task", async () => {
    await render({ url: "/?side=epic:e1" });
    await click([...document.querySelectorAll<HTMLElement>("[data-panel-body=epic] button")].find((b) => b.textContent?.includes("Add task"))!);
    const parent = q<HTMLInputElement>("[role=dialog] [aria-label='Part of']")!;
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
    const { router } = await mountAnywhere({ projects: [{ id: "p7", name: "Dali OS", kind: "Standard", section: "yours" }] });
    await fire();
    expect(dialog()!.textContent).toContain("Choose where the task goes.");
    await pick(byLabel("Project"), "Dali OS");
    expect(router.state.location.pathname + router.state.location.search).toBe("/projects/p7?tab=progress&new=1");
  });

  it("offers the Core taskboard to Core members", async () => {
    const { router } = await mountAnywhere({ projects: [{ id: "c1", name: "Core taskboard", kind: "CoreBoard", section: "lab" }] });
    await fire();
    await pick(byLabel("Project"), "Core taskboard");
    expect(router.state.location.pathname + router.state.location.search).toBe("/core?new=1");
  });

  it("offers the Education taskboard to an instructor with no project", async () => {
    const { router } = await mountAnywhere({ projects: [{ id: "e1", name: "Education taskboard", kind: "EducationBoard", section: "lab" }] });
    await fire();
    expect(dialog()!.textContent).not.toContain("You are not on a project yet.");
    await pick(byLabel("Project"), "Education taskboard");
    expect(router.state.location.pathname + router.state.location.search).toBe("/education/taskboard?new=1");
  });

  it("explains an empty list and a failed load", async () => {
    await mountAnywhere({ projects: [] });
    await fire();
    expect(dialog()!.textContent).toContain("You are not on a project yet.");
    act(() => extraRoots.splice(0).forEach((r) => r.unmount()));
    cleanup();
    await mountAnywhere({}, false);
    await fire();
    expect(dialog()!.textContent).toContain("Projects could not be loaded.");
  });

  it("builds the options and links", () => {
    const projects = [
      { id: "z", name: "Z", kind: "Standard" as const, section: "all" as const },
      { id: "a", name: "A", kind: "Standard" as const, section: "yours" as const },
      { id: "c", name: "Core taskboard", kind: "CoreBoard" as const, section: "lab" as const },
    ];
    expect(pickerOptions(projects).map((o) => o.value)).toEqual(["c", "a", "z"]);
    expect(hrefForChoice(projects, "a")).toBe("/projects/a?tab=progress&new=1");
    expect(hrefForChoice(projects, "c")).toBe("/core?new=1");
  });
});
