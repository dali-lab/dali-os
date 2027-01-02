// @vitest-environment jsdom
import { act } from "react";
import { createMemoryRouter, createRoutesStub, RouterProvider, useLocation } from "react-router";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { MilestoneItem } from "~/core/lib/milestones";
import { DialogProvider } from "~/components/ui/dialog";
import { ToastProvider } from "~/components/ui/toast";
import { getButton, renderDom, typeInto } from "~/test-utils/render";

const editor = vi.hoisted(() => ({ onChange: null as null | ((blocks: unknown[]) => void) }));
vi.mock("~/components/doc", () => ({
  DocEditor: ({ onChange }: { onChange: (blocks: unknown[]) => void }) => {
    editor.onChange = onChange;
    return null;
  },
}));
const dnd = vi.hoisted(() => ({ end: null as null | ((e: unknown) => void) }));
vi.mock("@dnd-kit/core", async (original) => {
  const real = await original<typeof import("@dnd-kit/core")>();
  return {
    ...real,
    DndContext: (props: Parameters<typeof real.DndContext>[0]) => {
      dnd.end = props.onDragEnd as never;
      return <real.DndContext {...props} />;
    },
  };
});

import { MilestonesPage, type MilestonesPageData } from "../MilestonesPage";

const day = (iso: string) => Date.parse(`${iso}T00:00:00Z`);
const term = (code: string, isCurrent = false) => ({
  id: `id-${code}`, code, label: code, startMs: day("2026-11-25"), endMs: day("2027-02-23"), isCurrent,
});
const page: MilestonesPageData = {
  terms: [term("26W"), term("26S", true)], term: term("26S", true), items: [], currentWeek: 4, selectedWeek: 4, missingLabel: null, isAdmin: false,
};
const item: MilestoneItem = {
  id: "m1", week: 5, kind: "Milestone", title: "Midterm demos", notes: null, position: 0, showOnProjects: false,
  owners: [], groups: [], projects: [], dueOn: null, notesDoc: null, checklist: [],
};

const action = vi.fn();
let where = "";
let refuse: string | null = null;
const PATH = "/core/milestones";

async function open(data: MilestonesPageData, search = "") {
  const Page = () => {
    where = useLocation().search;
    return <ToastProvider><DialogProvider><MilestonesPage page={data} /></DialogProvider></ToastProvider>;
  };
  const Stub = createRoutesStub([{
    path: PATH, Component: Page,
    action: async ({ request }) => {
      action(Object.fromEntries(await request.formData()));
      return refuse ? Response.json({ error: refuse }, { status: 400 }) : { ok: true };
    },
  }]);
  const { container } = renderDom(<Stub initialEntries={[PATH + search]} />);
  await act(async () => {});
  return container;
}

beforeEach(() => {
  action.mockReset();
  refuse = null;
  Element.prototype.scrollTo = vi.fn() as never;
  window.matchMedia = (() => ({ matches: true })) as never;
});

describe("Milestones toolbar", () => {
  it("picks the term from a list and goes back to that term's own week", async () => {
    const el = await open(page, "?week=7");
    expect(el.querySelector('[aria-label="Previous term"], [aria-label="Next term"]')).toBeNull();
    const picker = el.querySelector<HTMLElement>('[aria-label^="Term"]')!;
    expect(picker.textContent).toContain("26S (current)");
    await act(async () => picker.click());
    await act(async () => [...document.querySelectorAll<HTMLElement>("[role=option]")].find((o) => o.textContent!.includes("26W"))!.click());
    expect(where).toBe("?term=26W");
  });

  it("keeps the picker when the term in the link isn't set up", async () => {
    const el = await open({ ...page, term: null, missingLabel: "Fall 2027" });
    expect(el.textContent).toContain("Fall 2027 isn't set up yet");
    expect(el.querySelector('[aria-label^="Term"]')).not.toBeNull();
    expect(el.textContent).not.toContain("New milestone");
  });

  it("adds a milestone to the open week with New milestone", async () => {
    const el = await open(page);
    await act(async () => getButton(el, "New milestone").click());
    const field = el.querySelector<HTMLInputElement>('[aria-label="New milestone"]')!;
    expect(document.activeElement).toBe(field);
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(field, "Kickoff");
      field.dispatchEvent(new Event("input", { bubbles: true }));
    });
    await act(async () => field.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true })));
    expect(action).toHaveBeenCalledWith({ intent: "create", termId: "id-26S", week: "4", kind: "Milestone", title: "Kickoff" });
    expect(el.querySelector('[aria-label="New milestone"]')).toBeNull();
  });
});

describe("Milestones weeks", () => {
  it("marks this week in words, and opens another week with its dates", async () => {
    const el = await open({ ...page, items: [item] });
    const card = (w: number) => el.querySelector<HTMLElement>(`[aria-label="Week ${w}"]`)!;
    expect(card(4).textContent).toBe("Week 4Dec 21No goal yetThis week");
    expect(card(5).textContent).toBe("Week 5Dec 28Midterm demos");
    await act(async () => card(5).click());
    expect(where).toBe("?week=5");
    expect(el.querySelector("#milestones-week")!.textContent).toMatch(/^Week 5Dec 28.* – Jan 3/);
  });
});

it("asks before removing a checklist item, since its ticks go with it", async () => {
  const el = await open({ ...page, currentWeek: 5, selectedWeek: 5, items: [{ ...item, checklist: [{ id: "c1", title: "Book the room", done: true }] as never }] });
  const remove = () => act(async () => el.querySelector<HTMLElement>('[aria-label="Remove Book the room"]')!.click());
  const answer = (label: string) => act(async () => getButton(document.body, label).click());
  await remove();
  expect(document.body.textContent).toContain("Remove \u201cBook the room\u201d?");
  await answer("Cancel");
  expect(action).not.toHaveBeenCalled();
  await remove();
  await answer("Remove");
  expect(action).toHaveBeenCalledWith({ intent: "checklist-remove", itemId: "c1" });
});

const settle = () => act(async () => void (await new Promise((r) => setTimeout(r, 20))));
const toasts = () => document.querySelector("[data-toasts]")!.textContent;

describe("Milestones refused changes", () => {
  it("says why, and puts a dragged item back in its week", async () => {
    refuse = "Milestone not found";
    const el = await open({ ...page, items: [item] });
    const card = (w: number) => el.querySelector<HTMLElement>(`[aria-label="Week ${w}"]`)!.textContent;
    await act(async () => dnd.end!({ active: { id: "m1" }, over: { id: "week:6" } }));
    await settle();
    expect(action).toHaveBeenCalledWith({ intent: "move", id: "m1", toWeek: "6" });
    expect(toasts()).toContain("Milestone not found");
    expect(card(5)).toContain("Midterm demos");
    expect(card(6)).not.toContain("Midterm demos");
  });

  it("says nothing and keeps the move when it went through", async () => {
    const el = await open({ ...page, items: [item] });
    await act(async () => dnd.end!({ active: { id: "m1" }, over: { id: "week:6" } }));
    await settle();
    expect(toasts()).toBe("");
    expect(el.querySelector('[aria-label="Week 6"]')!.textContent).toContain("Midterm demos");
  });
});

it("lists an owner and a project that have left, so they can be taken off", async () => {
  const left = { ...item, owners: [{ id: "gone", name: "Grace Hopper" }], projects: [{ id: "old", name: "Old wiki" }] };
  const el = await open({ ...page, selectedWeek: 5, items: [left], members: [{ id: "ada", name: "Ada", photoUrl: null }], projects: [] });
  await act(async () => el.querySelector<HTMLElement>('[aria-label^="Assigned to"]')!.click());
  const options = [...document.querySelectorAll<HTMLElement>("[role=option]")];
  expect(options.map((o) => o.textContent).join("|")).toMatch(/Old wiki.*Ada.*Grace Hopper/);
  await act(async () => options.find((o) => o.textContent!.includes("Grace Hopper"))!.click());
  await settle();
  const sent = action.mock.lastCall![0];
  expect(sent.projectIds).toBe("old");
  expect(sent.ownerIds).not.toBe("gone");
});

it("doesn't add a milestone while Enter is picking a word", async () => {
  const el = await open(page);
  await act(async () => getButton(el, "New milestone").click());
  const field = el.querySelector<HTMLInputElement>('[aria-label="New milestone"]')!;
  typeInto(field, "Kick");
  await act(async () => void field.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true, isComposing: true })));
  expect(action).not.toHaveBeenCalled();
  expect(field.value).toBe("Kick");
});

it("saves notes typed just before leaving the page", async () => {
  const elsewhere = vi.fn();
  const router = createMemoryRouter(
    [
      {
        path: PATH,
        action: async ({ request }) => {
          action(Object.fromEntries(await request.formData()));
          return { ok: true };
        },
        Component: () => (
          <ToastProvider>
            <DialogProvider>
              <MilestonesPage page={{ ...page, selectedWeek: 5, items: [{ ...item, notes: "Old" }] }} />
            </DialogProvider>
          </ToastProvider>
        ),
      },
      { path: "/tasks", action: elsewhere, Component: () => null },
    ],
    { initialEntries: [PATH] },
  );
  renderDom(<RouterProvider router={router} />);
  await act(async () => editor.onChange!([{ type: "paragraph", content: "New" }]));
  await act(async () => router.navigate("/tasks"));
  await settle();
  expect(elsewhere).not.toHaveBeenCalled();
  expect(action).toHaveBeenCalledExactlyOnceWith({
    intent: "update",
    id: "m1",
    notesDoc: JSON.stringify([{ type: "paragraph", content: "New" }]),
  });
});
