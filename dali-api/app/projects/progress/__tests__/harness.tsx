import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { RouterProvider, createMemoryRouter, useLoaderData } from "react-router";
import { vi } from "vitest";
import { DialogProvider } from "~/components/ui/dialog";
import { FeatureFlagsProvider } from "~/components/FeatureFlags";
import type { FeatureFlagMap } from "~/lib/feature-flags";
import { ToastProvider } from "~/components/ui/toast";
import type { TaskBoardOptions, TaskCardModel } from "~/projects/lib/task-board";
import { ProgressTab } from "../ProgressTab";
import { SidePanelSlotProvider } from "~/components/side-panel/slot";
import type { BoardKind, ProgressBoardData, ProgressTimelineData } from "../types";

export const DAY = 86_400_000;
export const start = Date.UTC(2026, 9, 26);
export const sprints = [0, 1, 2].map((i) => ({
  number: i + 5,
  startsOn: start + i * 7 * DAY,
  endsOn: start + i * 7 * DAY + 6 * DAY,
  dueDefault: start + i * 7 * DAY + 6 * DAY,
}));

export function boardData(kind: BoardKind = "Standard"): ProgressBoardData {
  return {
    boardKind: kind,
    projectId: "p1",
    projectName: "Dalimap",
    teamSizes: {},
    anchor: "Monday",
    weekday: null,
    meetingId: null,
    todayMs: start + 8 * DAY,
    terms: [{ id: "t1", code: "26F", startMs: start - 30 * DAY, endMs: start + 40 * DAY, runs: true, sprints }],
    currentTermId: "t1",
    currentSprintStart: sprints[1]!.startsOn,
    canEditSettings: true,
    meetingOptions: [],
    labMilestones: [],
    members: [{ id: "u1", name: "Ada Lovelace", photoUrl: null }],
    rollups: {
      stories: { s1: { computed: "InProgress", override: null, effective: "InProgress" } },
      epics: { e1: { computed: "InProgress", override: "Done", effective: "Done" } },
    },
    taskFields: {
      t1: { sprintStartsOn: sprints[1]!.startsOn, carryCount: 0, carriedAt: null, completedAt: null, dueAtDefault: true, offeringId: null, outreach: null },
      t2: { sprintStartsOn: sprints[2]!.startsOn, carryCount: 0, carriedAt: null, completedAt: null, dueAtDefault: true, offeringId: null, outreach: null },
    },
  };
}

export function task(over: Partial<TaskCardModel> & { id: string }): TaskCardModel {
  return {
    title: "Task",
    description: null,
    status: "Todo",
    priority: "Normal",
    position: 0,
    dueAt: null,
    startsAt: null,
    epicId: null,
    storyId: null,
    dependsOn: [],
    checklist: null,
    assignees: [],
    domain: null,
    githubIssueUrl: null,
    githubIssueNumber: null,
    files: [],
    commentCount: 0,
    createdBy: { id: "u1", name: "Ada Lovelace" },
    createdAt: "2026-10-01T00:00:00.000Z",
    activityAt: "2026-10-01T00:00:00.000Z",
    hasUnread: false,
    ...over,
  };
}

export const defaultTasks = [
  task({ id: "t1", title: "Wire the thing", storyId: "s1", epicId: "e1", description: "Old text", checklist: [{ text: "First", done: false }] }),
  task({ id: "t2", title: "Second task", storyId: "s1", epicId: "e1", status: "Done" }),
];

export const defaultOptions = {
  members: [{ id: "u1", name: "Ada Lovelace", photoUrl: null, domainId: "d1" }],
  owners: [{ id: "u1", name: "Ada Lovelace", image: null }],
  domains: [{ id: "d1", name: "Design" }],
  repoUrls: [],
  termSpans: [],
  epics: [{ id: "e1", title: "Accounts", termIds: [] }],
  stories: [{ id: "s1", title: "Login story", epicId: "e1" }],
  projectFiles: [],
  terms: [],
  currentTermId: null,
} as unknown as TaskBoardOptions;

export type FetchCall = { url: string; method: string; body: unknown };

export function mockFetch(responses: Record<string, unknown> = {}) {
  const calls: FetchCall[] = [];
  const fn = vi.fn(async (url: string, init?: RequestInit) => {
    const method = init?.method ?? "GET";
    calls.push({ url, method, body: init?.body ? JSON.parse(String(init.body)) : undefined });
    const key = `${method} ${url}`;
    const data = key in responses ? responses[key] : method === "GET" ? { comments: [] } : { ok: true, id: "new1" };
    return { ok: true, status: 200, json: async () => data } as Response;
  });
  vi.stubGlobal("fetch", fn);
  return calls;
}

let container: HTMLDivElement | null = null;
let root: Root | null = null;

export function cleanup() {
  if (root) act(() => root!.unmount());
  container?.remove();
  root = null;
  container = null;
  document.body.innerHTML = "";
}

export async function render(opts: {
  kind?: BoardKind;
  url?: string;
  canEdit?: boolean;
  /** A function is the route's loader, so a revalidation reads the tasks again. */
  tasks?: TaskCardModel[] | (() => TaskCardModel[]);
  options?: TaskBoardOptions;
  data?: ProgressBoardData;
  timeline?: ProgressTimelineData | null;
  flags?: Partial<FeatureFlagMap>;
}) {
  const loadTasks = typeof opts.tasks === "function" ? opts.tasks : null;
  const fixedTasks = typeof opts.tasks === "function" ? [] : (opts.tasks ?? defaultTasks);
  function Board() {
    const loaded = useLoaderData() as TaskCardModel[] | undefined;
    return (
          <FeatureFlagsProvider flags={opts.flags ?? {}}>
          <ToastProvider>
            <DialogProvider>
              <SidePanelSlotProvider>
              <ProgressTab
                data={opts.data ?? boardData(opts.kind)}
                tasks={loaded ?? fixedTasks}
                options={opts.options ?? defaultOptions}
                canEdit={opts.canEdit ?? true}
                currentUserId="u1"
                currentUserName="Ada"
                timeline={opts.timeline === undefined ? { epics: [], terms: [] } : opts.timeline}
              />
              </SidePanelSlotProvider>
            </DialogProvider>
          </ToastProvider>
          </FeatureFlagsProvider>
    );
  }
  const router = createMemoryRouter(
    [{ path: "/", Component: Board, ...(loadTasks ? { loader: () => loadTasks() } : {}) }],
    { initialEntries: [opts.url ?? "/"] },
  );
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
  await act(async () => {
    root!.render(<RouterProvider router={router} />);
  });
  await flush();
  return { router, container: container! };
}

export async function flush() {
  await act(async () => {
    await new Promise((r) => setTimeout(r, 0));
  });
}

export function setValue(el: HTMLInputElement | HTMLTextAreaElement, value: string) {
  const proto = el instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
  Object.getOwnPropertyDescriptor(proto, "value")!.set!.call(el, value);
  el.dispatchEvent(new Event("input", { bubbles: true }));
}

export async function type(el: HTMLInputElement | HTMLTextAreaElement, value: string) {
  await act(async () => {
    el.focus();
    setValue(el, value);
  });
}

export async function blur(el: HTMLElement) {
  await act(async () => {
    el.blur();
  });
  await flush();
}

export async function click(el: Element | null) {
  if (!el) throw new Error("element not found");
  await act(async () => {
    (el as HTMLElement).click();
  });
  await flush();
}

export async function pick(trigger: Element | null, optionText: string) {
  await click(trigger);
  const option = [...document.querySelectorAll<HTMLElement>("[role=option], [role=menuitem], [role=menuitemradio], [role=menuitemcheckbox]")].find(
    (o) => o.textContent?.trim().startsWith(optionText) || [...o.querySelectorAll("span")].some((s) => s.textContent?.trim() === optionText),
  );
  if (!option) throw new Error(`option ${optionText} not found`);
  await click(option);
}

export const q = <T extends Element = HTMLElement>(sel: string) => document.querySelector<T>(sel);
export const byLabel = <T extends Element = HTMLElement>(label: string) => document.querySelector<T>(`[aria-label="${label}"]`);
