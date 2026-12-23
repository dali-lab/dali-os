// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { RouterProvider, createMemoryRouter } from "react-router";
import { DialogProvider } from "~/components/ui/dialog";
import { ToastProvider } from "~/components/ui/toast";
import { ProgressTab } from "~/projects/progress/ProgressTab";
import { boardData, click, defaultOptions, flush, task } from "~/projects/progress/__tests__/harness";
import type { OutreachBoardExtras, OutreachInitiative } from "~/alumni/lib/outreach-model";
import { OutreachProvider } from "../outreach-context";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const initiative: OutreachInitiative = {
  id: "e1",
  title: "Winter meetup",
  startsAt: null,
  endsAt: null,
  ownerId: null,
  ownerName: null,
  communityEventId: null,
  scheduledMeetingId: null,
  linkLabel: null,
  roles: [{ id: "r1", epicId: "e1", title: "Panelist", slots: 1, done: 1, checklist: null }],
};

const extras = (initiatives: OutreachInitiative[]): OutreachBoardExtras => ({ initiatives, declines: [], eventOptions: [], meetingOptions: [] });
const card = (id: string, title: string, over = {}) => task({ id, title, epicId: "e1", storyId: "r1", ...over });

let container: HTMLDivElement;
let root: Root;
let router: ReturnType<typeof createMemoryRouter>;

async function mount(url: string, initiatives: OutreachInitiative[], tasks = [card("t1", "Ada Lovelace · Panelist")]) {
  router = createMemoryRouter(
    [
      {
        path: "/",
        element: (
          <ToastProvider>
            <DialogProvider>
              <OutreachProvider rows={[]} extras={extras(initiatives)} currentUserId="u1" owners={[]}>
                <ProgressTab
                  data={boardData("AlumniOutreach")}
                  tasks={tasks}
                  options={defaultOptions}
                  canEdit
                  currentUserId="u1"
                  currentUserName="Ada"
                  timeline={null}
                />
              </OutreachProvider>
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
  await flush();
}

const buttonByText = (text: string) => [...document.querySelectorAll<HTMLButtonElement>("button")].find((b) => b.textContent?.trim().startsWith(text));
const params = () => new URLSearchParams(router.state.location.search);

beforeEach(() => vi.stubGlobal("fetch", vi.fn(async () => ({ ok: true, status: 200, json: async () => ({}) }) as Response)));

afterEach(() => {
  act(() => root.unmount());
  container.remove();
  document.body.innerHTML = "";
  vi.unstubAllGlobals();
});

describe("no initiatives", () => {
  it("explains the empty board, offers New initiative and disables Add alum", async () => {
    await mount("/", [], []);
    expect(container.textContent).toContain("No initiatives yet");
    expect(container.textContent).toContain("Initiatives hold the roles Core needs alumni for");
    expect(container.querySelector("[data-empty-state-art=columns]")).not.toBeNull();
    expect(container.querySelector("[data-view=board]")).toBeNull();
    expect(buttonByText("Add alum")!.disabled).toBe(true);
    expect(container.textContent).toContain("None yet");
  });

  it("opens the initiative dialog from New initiative", async () => {
    await mount("/", [], []);
    await click(buttonByText("New initiative")!);
    expect(document.body.querySelector("[role=dialog]")).not.toBeNull();
  });

  it("shows the same panel on the list view", async () => {
    await mount("/?view=list", [], []);
    expect(container.textContent).toContain("No initiatives yet");
    expect(container.querySelector("[data-view=list]")).toBeNull();
  });

  it("keeps Add alum enabled when initiatives exist", async () => {
    await mount("/", [initiative]);
    expect(buttonByText("Add alum")!.disabled).toBe(false);
  });
});

describe("empty status columns", () => {
  it("renders all four status columns with a placeholder card in each empty one", async () => {
    await mount("/", [initiative]);
    expect(container.querySelectorAll("[data-testid=board-column]")).toHaveLength(4);
    expect(container.querySelectorAll("[data-empty-column]")).toHaveLength(3);
    expect(container.textContent).not.toContain("No alumni");
  });

  it("keeps all four columns on a board with no cards when Show empty groups is off", async () => {
    await mount("/", [initiative], []);
    expect(container.querySelectorAll("[data-testid=board-column]")).toHaveLength(4);
  });
});

describe("search and filters match nobody", () => {
  it("names the query and clears it with Clear search", async () => {
    await mount("/?q=zzz", [initiative]);
    expect(container.textContent).toContain("No alumni match “zzz”");
    expect(container.querySelector("[data-empty-state-art=search]")).not.toBeNull();
    expect(container.querySelector("[data-view=board]")).toBeNull();
    expect(buttonByText("Clear filters")).toBeUndefined();
    await click(buttonByText("Clear search")!);
    expect(params().get("q")).toBeNull();
    expect(container.querySelector("[data-view=board]")).not.toBeNull();
  });

  it("uses the filters title with only Clear filters when no query is set", async () => {
    await mount("/?initiative=missing", [initiative]);
    expect(container.textContent).toContain("No alumni match these filters");
    expect(buttonByText("Clear search")).toBeUndefined();
    await click(buttonByText("Clear filters")!);
    expect(params().get("initiative")).toBeNull();
    expect(container.querySelector("[data-view=board]")).not.toBeNull();
  });

  it("offers both actions when a query and a filter are on, and shows the list the same way", async () => {
    await mount("/?view=list&q=zzz&initiative=missing", [initiative]);
    expect(container.textContent).toContain("No alumni match “zzz”");
    expect(buttonByText("Clear search")).toBeDefined();
    expect(buttonByText("Clear filters")).toBeDefined();
    expect(container.querySelector("[data-view=list]")).toBeNull();
  });

  it("does not replace an empty board that has no cards at all", async () => {
    await mount("/?q=zzz", [initiative], []);
    expect(container.textContent).not.toContain("No alumni match");
    expect(container.querySelector("[data-view=board]")).not.toBeNull();
  });
});

describe("grouped by initiative or owner with no alumni yet", () => {
  const open: OutreachInitiative = { ...initiative, id: "e2", title: "Mentors 27W", roles: [{ id: "r2", epicId: "e2", title: "Mentor", slots: 6, done: 0, checklist: null }] };
  const bare: OutreachInitiative = { ...initiative, id: "e3", title: "Boston weekend", roles: [] };
  const columns = () => [...container.querySelectorAll("[data-testid=board-column]")];

  it("keeps a column per initiative, with open roles, placeholders and No roles yet", async () => {
    await mount("/?group=initiative", [initiative, open, bare], []);
    expect(columns()).toHaveLength(3);
    expect(container.textContent).toContain("Mentor · 6 open");
    expect(container.querySelectorAll("[data-empty-column]")).toHaveLength(2);
    expect(container.querySelectorAll("[data-no-roles]")).toHaveLength(1);
    expect(columns().find((c) => c.textContent?.includes("Boston weekend"))!.textContent).toContain("No roles yet");
  });

  it("opens the initiative dialog from Add role", async () => {
    await mount("/?group=initiative", [bare], []);
    await click(buttonByText("Add role")!);
    expect(document.body.querySelector("[role=dialog]")).not.toBeNull();
  });

  it("shows No owner with the open roles when grouped by owner", async () => {
    await mount("/?group=owner", [initiative, open], []);
    expect(columns()).toHaveLength(1);
    expect(columns()[0]!.textContent).toContain("No owner");
    expect(columns()[0]!.textContent).toContain("Mentor · 6 open");
  });

  it("shows No owner as a placeholder when every role is filled", async () => {
    await mount("/?group=owner", [initiative], []);
    expect(columns()).toHaveLength(1);
    expect(container.querySelectorAll("[data-empty-column]")).toHaveLength(1);
  });
});

describe("archived initiatives", () => {
  const old: OutreachInitiative = {
    ...initiative,
    id: "e9",
    title: "Old meetup",
    archived: true,
    roles: [{ id: "r9", epicId: "e9", title: "Host", slots: 1, done: 0, checklist: null, archived: true }],
  };
  const oldCard = (id: string) => task({ id, title: "Grace Hopper · Host", epicId: "e9", storyId: "r9" });
  const columns = () => [...container.querySelectorAll("[data-testid=board-column]")];

  it("treats a board with only archived, empty initiatives as having none", async () => {
    await mount("/", [old], []);
    expect(container.textContent).toContain("No initiatives yet");
    expect(buttonByText("Add alum")!.disabled).toBe(true);
  });

  it("keeps cards under an archived initiative on the board but offers no Add alum without a live one", async () => {
    await mount("/", [old], [oldCard("t9")]);
    expect(container.querySelector("[data-view=board]")).not.toBeNull();
    expect(buttonByText("Add alum")!.disabled).toBe(true);
    const card = [...container.querySelectorAll("[data-testid=outreach-card]")].find((c) => c.textContent?.includes("Grace Hopper"))!;
    expect(card.textContent).toContain("Old meetup · Host");
    expect(card.textContent).toContain("Archived");
  });

  it("shows an archived initiative's column, tagged, only while it has cards, and no open roles in it", async () => {
    await mount("/?group=initiative", [initiative, old], [oldCard("t9")]);
    expect(columns()).toHaveLength(2);
    const oldColumn = columns().find((c) => c.textContent?.includes("Old meetup"))!;
    expect(oldColumn.textContent).toContain("Archived");
    expect(oldColumn.textContent).not.toContain("1 open");
    expect(columns().find((c) => c.textContent?.includes("Winter meetup"))!.textContent).not.toContain("Archived");

    act(() => root.unmount());
    container.remove();
    await mount("/?group=initiative", [initiative, old], []);
    expect(columns()).toHaveLength(1);
    expect(container.textContent).not.toContain("Old meetup");
  });

  it("leaves archived initiatives out of the initiative filter", async () => {
    await mount("/", [initiative, old], [oldCard("t9")]);
    await click(document.querySelector('[role=group][aria-label="Initiative"] button')!);
    const items = [...document.querySelectorAll<HTMLElement>("[role=menuitem], [role=menuitemcheckbox], [role=menuitemradio]")].map((m) =>
      m.textContent?.trim(),
    );
    expect(items).toContain("Winter meetup");
    expect(items).not.toContain("Old meetup");
  });
});
