// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { createMemoryRouter, RouterProvider } from "react-router";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

vi.mock("~/lib/db.server");
vi.mock("~/lib/auth", () => ({}));
vi.mock("~/lib/login-next", () => ({}));
vi.mock("~/lib/roles", () => ({}));
vi.mock("~/lib/tasks.server", () => ({}));
vi.mock("~/lib/notifications.server", () => ({}));
vi.mock("~/hooks/useUserTimeZone", () => ({ useUserTimeZone: () => "UTC" }));
vi.mock("~/components/RsvpButtons", () => ({
  RsvpButtons: () => null,
  notifyTasksChanged: vi.fn(),
}));
vi.mock("~/components/NotificationBell", () => ({ TASKS_CHANGED_EVENT: "x" }));
vi.mock("~/components/ui/floating", () => ({
  Tooltip: ({ children }: { children: React.ReactNode }) => children,
}));
vi.mock("~/components/ui/dialog", () => ({ useDialog: () => ({ confirm: vi.fn() }) }));
const toast = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn() }));
vi.mock("~/components/ui/toast", () => ({ useToast: () => toast }));

import NotificationsRoute from "~/routes/notifications";

const task = (id: string) => ({
  id,
  title: `Task ${id}`,
  body: null,
  link: null,
  createdAt: "2026-05-20T10:00:00.000Z",
  source: "general",
  eventType: null,
  dueAt: null,
  hasAction: false,
  formTodo: false,
});
const work = (id: string) => ({
  id,
  title: `Work ${id}`,
  projectId: "proj",
  projectName: "Atlas",
  status: "Todo",
  dueAt: null,
  activityAt: "2026-05-20T10:00:00.000Z",
  link: `/projects/proj?tab=board&task=${id}`,
});

let container: HTMLDivElement;
let root: Root;

async function mount(entry: string, data: Record<string, unknown>) {
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
  let current = data;
  const router = createMemoryRouter(
    [{ path: "/notifications", Component: NotificationsRoute, loader: () => current }],
    { initialEntries: [entry] },
  );
  await act(async () => {
    root.render(createElement(RouterProvider, { router }));
  });
  return {
    setData: (next: Record<string, unknown>) => {
      current = next;
    },
    revalidate: () => act(async () => void (await router.revalidate())),
  };
}

const base = {
  notifications: [],
  history: null,
  singleFeed: false,
  projectTasks: [],
  projectCursor: null,
  projectTotal: 0,
  tasks: [],
  tasksCursor: null,
  taskTotal: 0,
  generalTaskTotal: 0,
};

const text = () => container.textContent ?? "";
const click = (label: string) =>
  act(async () => {
    [...container.querySelectorAll("button")].find((b) => b.textContent?.includes(label))!.click();
  });

afterEach(() => {
  act(() => root.unmount());
  container.remove();
  vi.unstubAllGlobals();
});

const tick = (title: string) =>
  container.querySelector<HTMLButtonElement>(`[role="checkbox"][aria-label="${title} is done"]`)!;
const tabs = () => [...container.querySelectorAll('nav a')].map((t) => t.textContent);

describe("My tasks tab counts", () => {
  it("counts only General tasks past the first page on General, and the header sums the tabs", async () => {
    const ping = (id: string, taskId: string) => ({
      ...task(id),
      eventType: "task.assigned",
      link: `/projects/proj?tab=board&task=${taskId}`,
    });
    await mount("/notifications?tab=open", {
      ...base,
      tasks: [{ ...task("n1"), eventType: "meeting.invite" }, ping("n2", "p1"), ping("n3", "p1")],
      tasksCursor: "c",
      taskTotal: 77,
      generalTaskTotal: 10,
      projectTasks: [work("p1")],
      projectTotal: 1,
    });
    expect(tabs()).toEqual(["Project work1", "General10", "History"]);
    expect(text()).toContain("My tasks (11)");
  });

  it("leaves a read invite kept for its RSVP out of the tab and the header", async () => {
    await mount("/notifications?tab=open", {
      ...base,
      tasks: [task("n1")],
      taskTotal: 1,
      generalTaskTotal: 1,
      notifications: [
        {
          id: "inv",
          kind: "MeetingInvite",
          eventType: "meeting.invite",
          title: "Standup",
          body: null,
          link: null,
          readAt: "2026-05-20T11:00:00.000Z",
          createdAt: "2026-05-20T10:00:00.000Z",
          scheduledMeetingId: "m1",
          rsvp: null,
        },
      ],
    });
    expect(text()).toContain("Standup");
    expect(tabs()).toEqual(["Project work", "General1", "History"]);
    expect(text()).toContain("My tasks (1)");
  });
});

describe("My tasks paging", () => {
  it("shows the true totals and loads the next open page", async () => {
    const fetchMock = vi.fn(async () =>
      Response.json({ items: [task("n3"), task("n4")], nextCursor: null }),
    );
    vi.stubGlobal("fetch", fetchMock);
    await mount("/notifications?tab=open", {
      ...base,
      tasks: [task("n1"), task("n2")],
      tasksCursor: "2026-05-20T10:00:00.000Z|n2",
      taskTotal: 4,
      generalTaskTotal: 4,
      projectTotal: 7,
    });
    expect(text()).toContain("My tasks (11)");
    expect(text()).toContain("Showing 2 of 4");

    await click("Load more");
    expect(fetchMock).toHaveBeenCalledWith(
      "/api/my-tasks?kind=open&cursor=2026-05-20T10%3A00%3A00.000Z%7Cn2",
      expect.anything(),
    );
    expect(text()).toContain("Task n4");
    expect(text()).not.toContain("Load more");
  });

  it("removes a task from a loaded page once it is confirmed", async () => {
    const fetchMock = vi.fn(async (url: string) =>
      url.startsWith("/api/my-tasks")
        ? Response.json({ items: [task("n3"), task("n4")], nextCursor: "next" })
        : Response.json({ ok: true }),
    );
    vi.stubGlobal("fetch", fetchMock);
    const page = await mount("/notifications?tab=open", {
      ...base,
      tasks: [task("n1")],
      tasksCursor: "c",
      taskTotal: 5,
    });
    await click("Load more");
    expect(text()).toContain("Task n3");

    const card = [...container.querySelectorAll("button")].filter((b) => b.textContent === "Confirm")[1];
    await act(async () => card.click());
    expect(text()).not.toContain("Task n3");
    expect(text()).toContain("Task n4");
    expect(text()).toContain("Showing 2 of 4");

    page.setData({ ...base, tasks: [task("n1")], tasksCursor: "c", taskTotal: 4 });
    await page.revalidate();
    expect(text()).not.toContain("Task n3");
    expect(text()).toContain("Showing 2 of 4");
  });

  it("asks for project work by how many rows are still loaded", async () => {
    const fetchMock = vi.fn(async (url: string) =>
      url.startsWith("/api/my-tasks")
        ? Response.json({ items: [], nextCursor: null })
        : Response.json({ ok: true }),
    );
    vi.stubGlobal("fetch", fetchMock);
    const page = await mount("/notifications", {
      ...base,
      projectTasks: [work("p1"), work("p2")],
      projectCursor: "2",
      projectTotal: 6,
    });
    expect(text()).toContain("Showing 2 of 6");
    await act(async () => {
      tick("Work p1").click();
    });
    await click("Load more");
    expect(fetchMock).toHaveBeenCalledWith("/api/my-tasks?kind=project&cursor=1", expect.anything());
  });
});

describe("My tasks project work", () => {
  const DAY = 86_400_000;
  const due = (days: number) => new Date(Date.now() + days * DAY).toISOString();
  const groups = () =>
    [...container.querySelectorAll("section")].map((s) => [
      s.querySelector("h2")?.textContent,
      ...[...s.querySelectorAll("li a")].map((a) => a.textContent),
    ]);

  it("lists tasks by when they are due, and leaves out empty groups", async () => {
    await mount("/notifications", {
      ...base,
      projectTasks: [
        { ...work("p1"), dueAt: due(-2) },
        { ...work("p2"), dueAt: due(3), status: "InReview" },
        { ...work("p3"), dueAt: null },
      ],
      projectTotal: 3,
    });
    expect(groups()).toEqual([
      ["Overdue", "Work p1"],
      ["Next 7 days", "Work p2"],
      ["No due date", "Work p3"],
    ]);
    expect(text()).toContain("In review");
    expect(container.querySelector("li a")?.getAttribute("href")).toBe("/projects/proj?tab=board&task=p1");
  });

  it("keeps a ticked task in place as done, and Undo puts it back as it was", async () => {
    const moves: unknown[] = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string, init?: RequestInit) => {
        if (url.endsWith("/move")) moves.push(JSON.parse(String(init?.body)));
        return Response.json({ ok: true });
      }),
    );
    await mount("/notifications", {
      ...base,
      projectTasks: [{ ...work("p1"), status: "InProgress", dueAt: due(2) }, { ...work("p2"), dueAt: due(3) }],
      projectTotal: 2,
    });
    await act(async () => tick("Work p1").click());
    expect(tick("Work p1").getAttribute("aria-checked")).toBe("true");
    expect(groups()).toEqual([["Next 7 days", "Work p1", "Work p2"]]);
    expect(tabs()[0]).toBe("Project work1");

    const [message, options] = toast.success.mock.lastCall!;
    expect(message).toBe("Work p1 is done");
    await act(async () => options.actions[0].onClick());
    expect(moves).toEqual([
      { status: "Done", position: 0 },
      { status: "InProgress", position: 0, undoDone: true },
    ]);
    expect(tick("Work p1").getAttribute("aria-checked")).toBe("false");
    expect(tabs()[0]).toBe("Project work2");
  });

  it("takes a ticked task's unread pings with it", async () => {
    const fetchMock = vi.fn(async () => Response.json({ ok: true }));
    vi.stubGlobal("fetch", fetchMock);
    await mount("/notifications", {
      ...base,
      projectTasks: [work("p1")],
      projectTotal: 1,
      tasks: [{ ...task("n1"), eventType: "task.assigned", link: "/projects/proj?tab=board&task=p1" }],
      taskTotal: 1,
    });
    expect(tabs()[0]).toBe("Project work1");
    await act(async () => tick("Work p1").click());
    expect(fetchMock).toHaveBeenCalledWith("/api/notifications/n1/read", expect.anything());
    expect(text()).not.toContain("Task n1");
    expect(groups().map(([heading]) => heading)).toEqual(["No due date"]);
    expect(tabs()[0]).toBe("Project work");
    expect(text()).toContain("My tasks (0)");
  });

  it("offers no Undo to someone who can finish the task but not reopen it", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => Response.json({ ok: true, canReopen: false })));
    await mount("/notifications", { ...base, projectTasks: [work("p1")], projectTotal: 1 });
    await act(async () => tick("Work p1").click());
    expect(tick("Work p1").getAttribute("aria-checked")).toBe("true");
    expect((tick("Work p1") as HTMLButtonElement).disabled).toBe(true);
    expect(toast.success).toHaveBeenLastCalledWith("Work p1 is done", undefined);
  });

  it("says so when a task can't be marked done, and leaves it open", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response(null, { status: 403 })));
    await mount("/notifications", { ...base, projectTasks: [work("p1")], projectTotal: 1 });
    await act(async () => tick("Work p1").click());
    expect(toast.error).toHaveBeenCalledWith("Couldn't mark Work p1 done.");
    expect(tick("Work p1").getAttribute("aria-checked")).toBe("false");
  });

  it("shows other project news under Updates, below the tasks", async () => {
    await mount("/notifications", {
      ...base,
      projectTasks: [work("p1")],
      projectTotal: 1,
      tasks: [{ ...task("n1"), eventType: "task.assigned", link: "/projects/proj?tab=board&task=gone" }],
      taskTotal: 1,
    });
    expect(groups().map(([h]) => h)).toEqual(["No due date", "Updates"]);
    expect(text()).toContain("Task n1");
  });

  it("says when everything is done", async () => {
    await mount("/notifications", base);
    expect(text()).toContain("You're all caught up");
    expect(text()).toContain("New project tasks will show up here.");
  });
});
