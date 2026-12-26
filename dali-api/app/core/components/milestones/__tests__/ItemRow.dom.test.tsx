// @vitest-environment jsdom
import { act } from "react";
import { createRoutesStub } from "react-router";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { MilestoneItem } from "~/core/lib/milestones";
import { DialogProvider } from "~/components/ui/dialog";
import { ToastProvider } from "~/components/ui/toast";
import { getButton, renderDom } from "~/test-utils/render";

vi.mock("~/components/doc", () => ({ DocEditor: () => null }));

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
