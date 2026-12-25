// @vitest-environment jsdom
import { act } from "react";
import { MemoryRouter } from "react-router";
import { beforeEach, expect, it, vi } from "vitest";
import { click, getButton, renderDom } from "~/test-utils/render";

vi.mock("~/components/doc", () => ({ DocEditor: () => null }));

import { PageBarSlotProvider, usePageBarTargetSetters } from "~/components/shell/page-bar-slot";
import { MentorNoteView, type MentorNoteData } from "../MentorNoteView";

const Bar = () => <div id="bar" ref={usePageBarTargetSetters().statusRef} />;
const save = vi.fn();
const settle = () => act(async () => { await new Promise((r) => setTimeout(r, 0)); });

async function mount(variant: "page" | "overlay") {
  const data = {
    id: "n1", vibe: null, canEdit: true, pageId: "p1", collabToken: null, userName: "Ada", contentJson: null,
    mentor: { firstName: "Ada", lastName: "L", photoUrl: null }, mentee: { firstName: "Bo", lastName: "M", photoUrl: null },
    weekOfIso: "2026-04-06", weekNumber: 2, projectName: "Hood", termCode: "26S", domainDisplay: "Design",
  } as unknown as MentorNoteData;
  const { container } = renderDom(
    <MemoryRouter><PageBarSlotProvider><Bar /><MentorNoteView data={data} variant={variant} /></PageBarSlotProvider></MemoryRouter>,
  );
  await settle();
  return container;
}

beforeEach(() => {
  save.mockReset().mockResolvedValue({ ok: true });
  vi.stubGlobal("fetch", save);
});

it("says a rating is saved in the page bar, not beside the note", async () => {
  const c = await mount("page");
  click(getButton(c, "Concerning"));
  await settle();
  expect(c.querySelector("#bar [data-save-state]")!.getAttribute("data-save-state")).toBe("saved");
  expect(c.querySelectorAll("[data-save-state]")).toHaveLength(1);
});

it("keeps it inside the dialog when the note opens over the grid", async () => {
  const c = await mount("overlay");
  expect(c.querySelector("#bar [data-save-state]")).toBeNull();
  expect(c.querySelectorAll("[data-save-state]")).toHaveLength(1);
});

it("offers to try a failed rating again", async () => {
  save.mockResolvedValueOnce({ ok: false, status: 500 });
  const c = await mount("page");
  click(getButton(c, "Concerning"));
  await settle();
  const bar = c.querySelector<HTMLElement>("#bar")!;
  expect(bar.querySelector("[data-save-state]")!.getAttribute("data-save-state")).toBe("error");
  click(bar.querySelector("button")!);
  await settle();
  expect(bar.querySelector("[data-save-state]")!.getAttribute("data-save-state")).toBe("saved");
  expect(JSON.parse(save.mock.lastCall![1].body)).toEqual({ vibe: "Bad" });
});
