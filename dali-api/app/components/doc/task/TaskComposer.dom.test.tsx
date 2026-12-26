// @vitest-environment jsdom
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { FeatureFlagsProvider } from "~/components/FeatureFlags";
import { ToastProvider } from "~/components/ui/toast";
import { byLabel, click, flush, pick, q, type } from "~/projects/progress/__tests__/harness";
import { TaskComposer } from "./TaskComposer";
import type { ComposerOptions, TaskProject } from "./task-api";
import { taskBlockConfig, type TaskBlockConfig } from "./task-composer-state";

vi.mock("./place-task-block", () => ({ placeTaskBlock: vi.fn() }));
import { placeTaskBlock } from "./place-task-block";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const PROJECTS: TaskProject[] = [
  { id: "core1", name: "Core taskboard", kind: "CoreBoard", section: "lab" },
  { id: "edu1", name: "Education taskboard", kind: "EducationBoard", section: "lab" },
  { id: "std1", name: "Campus Compost", kind: "Standard", section: "yours" },
  { id: "std2", name: "Dining Hall Map", kind: "Standard", section: "all" },
];

const members = [
  { userId: "u1", name: "Ada Park", domainId: "design" },
  { userId: "u2", name: "Grace Hall", domainId: null },
];

const offering = {
  id: "o1",
  name: "Intro to Web",
  type: "Workshop",
  status: "Active",
  startsOn: null,
  endsOn: null,
  sessions: ["2099-01-10"],
  thisTerm: true,
  defaultDueAt: "2099-01-09T00:00:00.000Z",
};

const BOARDS: Record<string, ComposerOptions> = {
  std1: {
    members,
    viewerId: "u1",
    kind: "Standard",
    sprint: { number: 6, startsOn: "2026-11-30T00:00:00.000Z" },
    defaultDueAt: "2026-12-06T00:00:00.000Z",
    epics: [{ id: "e1", title: "Onboarding" }],
    stories: [{ id: "s1", title: "Sign up", epicId: "e1", epicTitle: "Onboarding" }],
    offerings: [],
  },
  std2: {
    members,
    viewerId: "u1",
    kind: "Standard",
    sprint: null,
    defaultDueAt: "2026-12-06T00:00:00.000Z",
    epics: [],
    stories: [],
    offerings: [],
  },
  core1: {
    members,
    viewerId: "u1",
    kind: "CoreBoard",
    sprint: { number: 3, startsOn: "2026-11-30T00:00:00.000Z" },
    defaultDueAt: "2026-12-06T00:00:00.000Z",
    epics: [],
    stories: [],
    offerings: [],
  },
  edu1: {
    members,
    viewerId: "u1",
    kind: "EducationBoard",
    sprint: null,
    defaultDueAt: "2026-12-06T00:00:00.000Z",
    epics: [],
    stories: [],
    offerings: [offering],
  },
};

type Call = { url: string; method: string; body: Record<string, unknown> | undefined };
let calls: Call[];
let root: Root | null = null;
let host: HTMLElement;
const editor = { domElement: null, focus: vi.fn() };

beforeEach(() => {
  calls = [];
  vi.stubGlobal(
    "ResizeObserver",
    class {
      observe() {}
      disconnect() {}
    },
  );
  vi.mocked(placeTaskBlock).mockClear();
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string, init?: RequestInit) => {
      const method = init?.method ?? "GET";
      calls.push({ url, method, body: init?.body ? JSON.parse(String(init.body)) : undefined });
      const board = /projectId=([^&]+)/.exec(url)?.[1];
      const data = method === "GET" && board ? BOARDS[board] : { id: "new-task" };
      return new Response(JSON.stringify(data), { status: 200 });
    }),
  );
});

afterEach(async () => {
  await act(async () => root?.unmount());
  root = null;
  host?.remove();
  document.body.innerHTML = "";
  vi.unstubAllGlobals();
});

async function open(config: TaskBlockConfig | null) {
  host = document.createElement("div");
  document.body.appendChild(host);
  root = createRoot(host);
  await act(async () => {
    root!.render(
      createElement(FeatureFlagsProvider, {
        flags: {},
        children: createElement(
          ToastProvider,
          null,
          createElement(TaskComposer, { editor: editor as never, anchorId: "b1", config: config!, onClose: vi.fn() }),
        ),
      }),
    );
  });
  await flush();
}

const chip = (label: string) => byLabel(label);
const text = () => q("[data-task-composer]")!.textContent ?? "";
const dueChip = () => chip("Due date")!;
const add = () => [...document.querySelectorAll("button")].find((b) => b.textContent === "Add task") as HTMLButtonElement;
const posted = () => calls.find((c) => c.method === "POST")!;

describe("TaskComposer in a project's own doc", () => {
  it("fixes the board and shows status, sprint, owner, parent and the suggested deadline", async () => {
    await open(taskBlockConfig(PROJECTS, "std1"));
    expect(chip("Board")).toBeNull();
    expect(chip("Status")!.textContent).toBe("To do");
    expect(q("[data-chip=sprint]")!.textContent).toBe("Sprint 6");
    expect(chip("Assignee")!.textContent).toContain("Ada (you)");
    expect(chip("Part of")!.textContent).toBe("Part of");
    expect(chip("Offering")).toBeNull();
    expect(dueChip().textContent).toBe("Due Sun, Dec 6");
    expect(text()).toContain("Due date is the end of Sprint 6.");
  });

  it("never needs a date: Add is ready with only a title", async () => {
    await open(taskBlockConfig(PROJECTS, "std1"));
    expect(add().disabled).toBe(true);
    await type(chip("Task title") as HTMLInputElement, "Send the SOW");
    expect(add().disabled).toBe(false);
  });

  it("creates the task with the defaults, then fills the domain from the owner", async () => {
    await open(taskBlockConfig(PROJECTS, "std1"));
    await type(chip("Task title") as HTMLInputElement, "Send the SOW");
    await click(add());
    expect(posted().url).toBe("/api/projects/std1/tasks");
    expect(posted().body).toEqual({
      title: "Send the SOW",
      status: "Todo",
      dueAt: null,
      assigneeIds: ["u1"],
      sprintStartsOn: "2026-11-30T00:00:00.000Z",
    });
    expect(calls.find((c) => c.method === "PATCH")).toMatchObject({ url: "/api/tasks/new-task", body: { domainId: "design" } });
    expect(placeTaskBlock).toHaveBeenCalledWith(editor, "b1", { taskId: "new-task", projectId: "std1", label: "Send the SOW" });
  });

  it("leaves the suggested deadline to the server, so it stays a default", async () => {
    await open(taskBlockConfig(PROJECTS, "std1"));
    expect(dueChip().textContent).toBe("Due Sun, Dec 6");
    await type(chip("Task title") as HTMLInputElement, "Send the SOW");
    await click(add());
    expect(posted().body).toMatchObject({ status: "Todo", dueAt: null, sprintStartsOn: "2026-11-30T00:00:00.000Z" });
  });

  it("still sends a date the author picked", async () => {
    await open(taskBlockConfig(PROJECTS, "std1"));
    await click(dueChip());
    const day = [...document.querySelectorAll<HTMLElement>("[role=dialog] button")].find((b) => b.textContent === "10");
    await click(day!);
    await type(chip("Task title") as HTMLInputElement, "Send the SOW");
    await click(add());
    expect(String(posted().body!.dueAt)).toMatch(/-10T00:00:00.000Z$/);
  });

  it("files the task under the picked parent story", async () => {
    await open(taskBlockConfig(PROJECTS, "std1"));
    await type(chip("Task title") as HTMLInputElement, "Send the SOW");
    await pick(chip("Part of"), "Sign up");
    expect(chip("Part of")!.textContent).toContain("Sign up");
    await click(add());
    expect(posted().body).toMatchObject({ storyId: "s1", epicId: "e1" });
  });

  it("files the task under an epic with no story", async () => {
    await open(taskBlockConfig(PROJECTS, "std1"));
    await type(chip("Task title") as HTMLInputElement, "Send the SOW");
    await pick(chip("Part of"), "Onboarding");
    expect(chip("Part of")!.textContent).toContain("Onboarding");
    await click(add());
    expect(posted().body).toMatchObject({ epicId: "e1" });
    expect(posted().body).not.toHaveProperty("storyId");
  });

  it("assigns several people, offering only the board's team", async () => {
    await open(taskBlockConfig(PROJECTS, "std1"));
    await type(chip("Task title") as HTMLInputElement, "Send the SOW");
    await click(chip("Assignee"));
    expect([...document.querySelectorAll("[role=option]")].map((o) => o.textContent)).toEqual([
      expect.stringContaining("Ada Park (you)"),
      expect.stringContaining("Grace Hall"),
    ]);
    await click([...document.querySelectorAll("[role=option]")][1]!);
    expect(chip("Assignee")!.textContent).toContain("Ada (you) +1");
    await click(add());
    expect(posted().body).toMatchObject({ assigneeIds: ["u1", "u2"] });
  });

  it("can leave the task unassigned", async () => {
    await open(taskBlockConfig(PROJECTS, "std1"));
    await type(chip("Task title") as HTMLInputElement, "Send the SOW");
    await click(chip("Assignee"));
    await click(q("[role=option]"));
    expect(chip("Assignee")!.textContent).toContain("Unassigned");
    await click(add());
    expect(posted().body).not.toHaveProperty("assigneeIds");
    expect(calls.some((c) => c.method === "PATCH")).toBe(false);
  });

  it("sends a date the author picked and drops the hint", async () => {
    await open(taskBlockConfig(PROJECTS, "std1"));
    await click(dueChip());
    const day = [...document.querySelectorAll<HTMLElement>("[role=dialog] button")].find((b) => b.textContent === "10");
    await click(day!);
    expect(text()).not.toContain("Due date is the end of Sprint 6.");
    await type(chip("Task title") as HTMLInputElement, "Send the SOW");
    await click(add());
    expect(String(posted().body!.dueAt)).toMatch(/-10T00:00:00.000Z$/);
  });

  it("hides the sprint and deadline for Backlog and sends neither", async () => {
    await open(taskBlockConfig(PROJECTS, "std1"));
    await pick(chip("Status"), "Backlog");
    expect(q("[data-chip=sprint]")).toBeNull();
    expect(chip("Due date")).toBeNull();
    await type(chip("Task title") as HTMLInputElement, "Send the SOW");
    await click(add());
    expect(posted().body).toEqual({ title: "Send the SOW", status: "Backlog", dueAt: null, assigneeIds: ["u1"] });
  });

  it("leaves a project with no running sprint on the week's end", async () => {
    await open({ ...taskBlockConfig(PROJECTS, "std2")!, projectId: "std2" });
    expect(q("[data-chip=sprint]")).toBeNull();
    expect(text()).toContain("Due date is the end of this week.");
  });
});

describe("TaskComposer on the lab boards", () => {
  it("gives the Core board a sprint and owner but no parent or offering", async () => {
    await open({ ...taskBlockConfig(PROJECTS, null)!, defaultProjectId: "core1" });
    expect(chip("Board")!.textContent).toBe("Core taskboard");
    expect(q("[data-chip=sprint]")!.textContent).toBe("Sprint 3");
    expect(chip("Assignee")).toBeTruthy();
    expect(chip("Part of")).toBeNull();
    expect(chip("Offering")).toBeNull();
    expect(dueChip().textContent).toBe("Due Sun, Dec 6");
    await type(chip("Task title") as HTMLInputElement, "Plan the retreat");
    await click(add());
    expect(posted().url).toBe("/api/projects/core1/tasks");
    expect(calls.some((c) => c.method === "PATCH")).toBe(false);
  });

  it("gives the Education board an offering but no sprint or parent", async () => {
    await open({ ...taskBlockConfig(PROJECTS, null)!, defaultProjectId: "edu1" });
    expect(chip("Offering")!.textContent).toBe("No offering");
    expect(q("[data-chip=sprint]")).toBeNull();
    expect(chip("Part of")).toBeNull();
    expect(dueChip().textContent).toBe("Due Sun, Dec 6");
    expect(text()).toContain("Due date is the end of this week.");
  });

  it("moves the deadline to the day before the chosen offering's next session", async () => {
    await open({ ...taskBlockConfig(PROJECTS, null)!, defaultProjectId: "edu1" });
    await pick(chip("Offering"), "Intro to Web");
    expect(dueChip().textContent).toBe("Due Fri, Jan 9");
    expect(text()).toContain("Due the day before the offering's next session.");
    await type(chip("Task title") as HTMLInputElement, "Prep the slides");
    await click(add());
    expect(posted().body).toMatchObject({ offeringId: "o1", dueAt: null });
    expect(posted().body).not.toHaveProperty("sprintStartsOn");
  });

  it("starts an offering's doc on the Education board with that offering", async () => {
    await open(taskBlockConfig(PROJECTS, null, "o1"));
    expect(chip("Board")!.textContent).toBe("Education taskboard");
    expect(chip("Offering")!.textContent).toBe("Intro to Web");
    expect(dueChip().textContent).toBe("Due Fri, Jan 9");
  });

  it("drops the prefilled offering when switching to another board and back keeps it", async () => {
    await open(taskBlockConfig(PROJECTS, null, "o1"));
    await click(chip("Board"));
    await click([...document.querySelectorAll("[role=option]")].find((o) => o.textContent?.includes("Core taskboard"))!);
    expect(chip("Offering")).toBeNull();
    await click(chip("Board"));
    await click([...document.querySelectorAll("[role=option]")].find((o) => o.textContent?.includes("Education taskboard"))!);
    expect(chip("Offering")!.textContent).toBe("Intro to Web");
  });
});

describe("TaskComposer board picker", () => {
  const sectionNames = () => [...document.querySelectorAll("[role=listbox] [role=group]")].map((g) => g.getAttribute("aria-label"));
  const optionNames = () => [...document.querySelectorAll("[role=option]")].map((o) => o.textContent);

  it("lists lab boards, your projects, then all projects", async () => {
    await open(taskBlockConfig(PROJECTS, null));
    expect(chip("Board")!.textContent).toBe("Pick a board");
    await click(chip("Board"));
    expect(sectionNames()).toEqual(["Lab boards", "Your projects", "All projects"]);
    expect(optionNames()).toEqual(["Core taskboard", "Education taskboard", "Campus Compost", "Dining Hall Map"]);
  });

  it("gives each board a swatch in its area's tint", async () => {
    await open(taskBlockConfig(PROJECTS, null));
    await click(chip("Board"));
    const swatches = [...document.querySelectorAll<HTMLElement>("[data-board-swatch]")].map((s) => s.getAttribute("data-area-tile"));
    expect(swatches).toEqual(["core", "education", "projects", "projects"]);
  });

  it("filters every section by the search", async () => {
    await open(taskBlockConfig(PROJECTS, null));
    await click(chip("Board"));
    await type(chip("Search boards") as HTMLInputElement, "dining");
    expect(sectionNames()).toEqual(["All projects"]);
    await type(chip("Search boards") as HTMLInputElement, "taskboard");
    expect(sectionNames()).toEqual(["Lab boards"]);
    await type(chip("Search boards") as HTMLInputElement, "zzz");
    expect(sectionNames()).toEqual([]);
    expect(document.querySelector("[role=listbox]")!.textContent).toContain("No boards match.");
  });

  it("offers only what the viewer can add to", async () => {
    await open(taskBlockConfig(PROJECTS.filter((p) => p.kind === "Standard" && p.section === "yours"), null));
    await click(chip("Board"));
    expect(sectionNames()).toEqual(["Your projects"]);
  });

  it("picks a board and loads its fields", async () => {
    await open(taskBlockConfig(PROJECTS, null));
    await click(chip("Board"));
    await click([...document.querySelectorAll("[role=option]")].find((o) => o.textContent === "Campus Compost")!);
    expect(chip("Board")!.textContent).toBe("Campus Compost");
    expect(chip("Part of")).toBeTruthy();
    expect(q("[data-chip=sprint]")!.textContent).toBe("Sprint 6");
  });

  it("doesn't create the task when Enter accepts a word from an input method", async () => {
    await open(taskBlockConfig(PROJECTS, "std1"));
    const title = byLabel<HTMLInputElement>("Task title")!;
    await type(title, "\u5730\u56f3");
    const enter = async (init: KeyboardEventInit) => {
      await act(async () => void title.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true, ...init })));
      await flush();
    };
    await enter({ isComposing: true });
    expect(calls.filter((c) => c.method === "POST")).toEqual([]);
    await enter({});
    expect(calls.filter((c) => c.method === "POST")).toHaveLength(1);
  });
});
