// @vitest-environment jsdom
import { act, useState } from "react";
import { createRoutesStub } from "react-router";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { MilestoneItem } from "~/core/lib/milestones";
import { DialogProvider } from "~/components/ui/dialog";
import { ToastProvider } from "~/components/ui/toast";
import { getButton, renderDom } from "~/test-utils/render";

const editor = vi.hoisted(() => ({ onChange: null as null | ((blocks: unknown[]) => void) }));
vi.mock("~/components/doc", () => ({
  DocEditor: ({ onChange }: { onChange: (blocks: unknown[]) => void }) => {
    editor.onChange = onChange;
    return null;
  },
}));

import { ItemRow } from "../MilestonesPage";

const send = vi.fn();
const item: MilestoneItem = {
  id: "m1", week: 1, kind: "Milestone", title: "Kickoff", notes: "Bring snacks", position: 0, showOnProjects: false,
  owners: [], groups: [], projects: [], dueOn: null, notesDoc: null,
  checklist: [{ id: "c1", title: "Book a room", done: false, checkedBy: [] }],
};
const dialog = () => document.querySelector("[role=dialog]")!;

async function pick(row: string) {
  const Stub = createRoutesStub([
    { path: "/", Component: () => <ToastProvider><DialogProvider><ul><ItemRow item={item} choices={{ members: [], groups: [], projects: [] }} send={send} /></ul></DialogProvider></ToastProvider> },
  ]);
  const { container } = renderDom(<Stub />);
  await act(async () => container.querySelector<HTMLElement>('[aria-label="Actions for this item"]')!.click());
  await act(async () => [...document.querySelectorAll<HTMLElement>("[role=menuitem]")].find((r) => r.textContent === row)!.click());
}

beforeEach(() => send.mockReset());

describe("milestone row menu", () => {
  it.each([
    ["Delete", 'Delete “Kickoff”?', { intent: "delete", id: "m1" }],
    ["Remove notes", "Remove these notes?", { intent: "update", id: "m1", notesDoc: "null" }],
    ["Remove checklist", "Its item is deleted.", { intent: "checklist-clear", id: "m1" }],
  ])("%s asks first", async (row, asks, sent) => {
    await pick(row);
    expect(dialog().textContent).toContain(asks);
    expect(send).not.toHaveBeenCalled();
    await act(async () => getButton(dialog(), row.split(" ")[0]).click());
    expect(send).toHaveBeenCalledExactlyOnceWith(sent);
  });

  it.each(["Delete", "Remove notes", "Remove checklist"])("%s changes nothing when cancelled", async (row) => {
    await pick(row);
    await act(async () => getButton(dialog(), "Cancel").click());
    expect(send).not.toHaveBeenCalled();
  });
});

describe("notes still being typed", () => {
  const typed = [{ type: "paragraph", content: "Typed" }];
  const update = { intent: "update", id: "m1", notesDoc: JSON.stringify(typed) };

  async function row(over: Partial<MilestoneItem> = {}) {
    let hide = () => {};
    const Page = () => {
      const [shown, setShown] = useState(true);
      hide = () => setShown(false);
      return (
        <ToastProvider>
          <DialogProvider>
            <ul>{shown && <ItemRow item={{ ...item, ...over }} choices={{ members: [], groups: [], projects: [] }} send={send} />}</ul>
          </DialogProvider>
        </ToastProvider>
      );
    };
    const Stub = createRoutesStub([{ path: "/", Component: Page }]);
    const { container } = renderDom(<Stub />);
    const choose = async (label: string) => {
      await act(async () => container.querySelector<HTMLElement>('[aria-label="Actions for this item"]')!.click());
      await act(async () => [...document.querySelectorAll<HTMLElement>("[role=menuitem]")].find((r) => r.textContent === label)!.click());
    };
    return { choose, hide: () => act(async () => hide()) };
  }
  const type = () => act(async () => editor.onChange!(typed));

  it("are saved when the row goes away", async () => {
    const { hide } = await row();
    await type();
    await hide();
    expect(send).toHaveBeenCalledExactlyOnceWith(update);
  });

  it("don't come back after Remove notes", async () => {
    const { choose } = await row();
    await choose("Remove notes");
    await type();
    await act(async () => getButton(dialog(), "Remove").click());
    expect(send).toHaveBeenCalledExactlyOnceWith({ intent: "update", id: "m1", notesDoc: "null" });
  });

  it("aren't sent for an item that was just deleted", async () => {
    const { choose, hide } = await row();
    await choose("Delete");
    await type();
    await act(async () => getButton(dialog(), "Delete").click());
    await hide();
    expect(send).toHaveBeenCalledExactlyOnceWith({ intent: "delete", id: "m1" });
  });

  it("save again once notes are added back", async () => {
    const { choose, hide } = await row({ notes: null });
    await choose("Add notes");
    await choose("Remove notes");
    await choose("Add notes");
    await type();
    await hide();
    expect(send).toHaveBeenCalledExactlyOnceWith(update);
  });
});
