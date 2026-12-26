// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { RouterProvider, createMemoryRouter } from "react-router";
import { ToastProvider } from "~/components/ui/toast";
import { DialogProvider } from "~/components/ui/dialog";
import { ProgressTab } from "../ProgressTab";
import { SidePanelSlotProvider } from "~/components/side-panel/slot";
import type { BoardKind, ProgressBoardData } from "../types";
import { defaultOptions, task } from "./harness";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const DAY = 86_400_000;
const start = Date.UTC(2026, 9, 26);

function data(kind: BoardKind): ProgressBoardData {
  const sprints = [0, 1, 2].map((i) => ({
    number: i + 5,
    startsOn: start + i * 7 * DAY,
    endsOn: start + i * 7 * DAY + 6 * DAY,
    dueDefault: start + i * 7 * DAY + 6 * DAY,
  }));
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
    rollups: { stories: {}, epics: {} },
    taskFields: { t1: { sprintStartsOn: sprints[1]!.startsOn, carryCount: 1, carriedAt: null, completedAt: null, dueAtDefault: true, offeringId: null, outreach: null } },
  };
}

const tasks = [task({ id: "t1", title: "Wire the thing" })];
const options = defaultOptions;

let container: HTMLDivElement;
let root: Root;

async function render(kind: BoardKind, url = "/", canEdit = true) {
  const router = createMemoryRouter(
    [
      {
        path: "/",
        element: (
          <ToastProvider>
            <DialogProvider>
              <SidePanelSlotProvider>
              <ProgressTab
                data={data(kind)}
                tasks={tasks}
                options={options}
                canEdit={canEdit}
                currentUserId="u1"
                currentUserName="Ada"
                timeline={{ epics: [], terms: [] }}
              />
              </SidePanelSlotProvider>
            </DialogProvider>
          </ToastProvider>
        ),
      },
    ],
    { initialEntries: [url] },
  );
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
  await act(async () => {
    root.render(<RouterProvider router={router} />);
  });
  return router;
}

beforeEach(() => {
  vi.stubGlobal("fetch", vi.fn(async () => ({ ok: true, status: 200, json: async () => ({ comments: [] }) }) as Response));
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
  vi.unstubAllGlobals();
});

const radios = () => [...container.querySelectorAll("[role=radio]")].map((r) => r.textContent);

describe("ProgressTab", () => {
  it("opens on the board with the current sprint in the picker", async () => {
    await render("Standard");
    expect(container.querySelector("[data-view=board]")).not.toBeNull();
    expect(radios()).toEqual(["Tasks", "Plan", "Board", "List"]);
    expect(container.textContent).toContain("Sprint 6");
    expect(container.textContent).toContain("Current");
  });

  it("offers only Board and List on the Core board", async () => {
    await render("CoreBoard", "/?view=timeline");
    expect(radios()).toEqual(["Board", "List"]);
    expect(container.querySelector("[data-view=board]")).not.toBeNull();
  });

  it("switches views through the URL", async () => {
    const router = await render("Standard");
    const list = [...container.querySelectorAll<HTMLElement>("[role=radio]")].find((r) => r.textContent === "List")!;
    await act(async () => list.click());
    expect(router.state.location.search).toBe("?view=list");
    expect(container.querySelector("[data-view=list]")).not.toBeNull();
  });

  it("shows All sprints in the list picker and lists tasks from every sprint", async () => {
    await render("Standard", "/?view=list&sprint=all");
    expect(container.querySelector("[aria-label=Sprint]")!.textContent).toContain("All sprints");
    expect(container.querySelector("[data-view=list]")!.textContent).toContain("Wire the thing");
  });

  it("ignores All sprints on the board and keeps the current sprint", async () => {
    await render("Standard", "/?sprint=all");
    const picker = container.querySelector("[aria-label=Sprint]")!.textContent!;
    expect(picker).toContain("Sprint 6");
    expect(picker).not.toContain("All sprints");
  });

  it("offers All sprints only from the list picker menu", async () => {
    await render("Standard", "/?view=list");
    const trigger = container.querySelector<HTMLElement>("[aria-label=Sprint] button[aria-haspopup=dialog]")!;
    await act(async () => trigger.click());
    expect(document.body.textContent).toContain("All sprints");
  });

  it("swaps the sprint picker for the term on the timeline, keeping Filter and Display", async () => {
    await render("Standard", "/?view=timeline");
    expect(container.querySelector("[data-view=timeline]")).not.toBeNull();
    expect(container.querySelector("[aria-label=Sprint]")).toBeNull();
    expect(container.textContent).toContain("Display");
    expect(container.textContent).toContain("Filter");
  });

  it("shows a count badge for active filters", async () => {
    await render("Standard", "/?owner=u1&overdue=1");
    const filter = container.querySelector<HTMLElement>("[aria-label^='Filter']")!;
    expect(filter.getAttribute("aria-label")).toBe("Filter, 2 active");
  });

  it("opens the task panel from ?task= and from ?side=", async () => {
    await render("Standard", "/?task=t1");
    expect(container.querySelector<HTMLInputElement>("[data-side-panel=task] [aria-label=Title]")!.value).toBe("Wire the thing");
    act(() => root.unmount());
    container.remove();
    await render("Standard", "/?side=story:s1");
    expect(container.querySelector<HTMLInputElement>("[data-side-panel=story] [aria-label=Title]")!.value).toBe("Login story");
  });

  it("closes the panel by clearing the URL", async () => {
    const router = await render("Standard", "/?task=t1&view=list");
    const close = container.querySelector<HTMLElement>("[aria-label='Close panel']")!;
    await act(async () => close.click());
    expect(router.state.location.search).toBe("?view=list");
    expect(container.querySelector("[data-side-panel]")).toBeNull();
  });

  it("hides New task from viewers who cannot edit", async () => {
    await render("Standard", "/", false);
    expect(container.textContent).not.toContain("New task");
  });
});
