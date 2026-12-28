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

async function mount(variant: "page" | "overlay", over: Partial<MentorNoteData> = {}) {
  const data = {
    id: "n1", vibe: null, canEdit: true, pageId: "p1", collabToken: null, userName: "Ada", contentJson: null,
    mentor: { firstName: "Ada", lastName: "L", photoUrl: null }, mentee: { firstName: "Bo", lastName: "M", photoUrl: null },
    weekOfIso: "2026-04-06", weekNumber: 2, projectName: "Hood", termCode: "26S", domainDisplay: "Design", ...over,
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

it("says it beside the ratings, not in the page bar, when the note opens over the grid", async () => {
  const c = await mount("overlay");
  click(getButton(c, "Concerning"));
  await settle();
  expect(c.querySelector("#bar")!.textContent).toBe("");
  expect(c.textContent).toContain("Saved");
});

it("saves a failed rating again when it is picked again over the grid", async () => {
  save.mockResolvedValueOnce({ ok: false, status: 500 });
  const c = await mount("overlay");
  click(getButton(c, "Concerning"));
  await settle();
  expect(c.querySelector("[data-save-state]")!.getAttribute("data-save-state")).toBe("error");
  click(getButton(c, "Concerning"));
  await settle();
  expect(save).toHaveBeenCalledTimes(2);
  expect(c.textContent).toContain("Saved");
});

it("offers to try a failed rating again over the grid", async () => {
  save.mockResolvedValueOnce({ ok: false, status: 500 });
  const c = await mount("overlay");
  click(getButton(c, "Concerning"));
  await settle();
  click(getButton(c, "Try again"));
  await settle();
  expect(save).toHaveBeenCalledTimes(2);
  expect(c.textContent).toContain("Saved");
});

it("shows a reader only the rating over the grid, with nothing to press", async () => {
  const c = await mount("overlay", { canEdit: false, vibe: "Good" });
  expect(c.textContent).toContain("Excellent");
  expect(c.textContent).not.toContain("Concerning");
  expect(c.querySelector("button")).toBeNull();
});

it("shows the rating to a reader who can't change it", async () => {
  const c = await mount("page", { canEdit: false, vibe: "Good" });
  const [good, other] = ["Excellent", "Concerning"].map((name) => getButton(c, name));
  expect(good.getAttribute("aria-pressed")).toBe("true");
  click(other);
  await settle();
  expect(save).not.toHaveBeenCalled();
  expect(other.getAttribute("aria-pressed")).toBe("false");
});

it("gives the picked rating its color, and leaves the others plain", async () => {
  const c = await mount("page", { vibe: "Bad" });
  expect(getButton(c, "Concerning").className).toContain("os-tone--danger");
  expect(getButton(c, "Excellent").className).not.toContain("os-tone");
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

it("takes up a rating the server sends later, but not over one being saved", async () => {
  const at = (vibe: "Good" | null) =>
    ({ id: "n1", vibe, canEdit: true, pageId: "p1", mentor: { firstName: "Ada" }, mentee: { firstName: "Bo" }, weekOfIso: "2026-04-06" }) as unknown as MentorNoteData;
  const ui = (vibe: "Good" | null) => <MemoryRouter><MentorNoteView data={at(vibe)} variant="overlay" /></MemoryRouter>;
  const { container, rerender } = renderDom(ui(null));
  await settle();
  rerender(ui("Good"));
  expect(getButton(container, "Excellent").getAttribute("aria-pressed")).toBe("true");
  save.mockReturnValueOnce(new Promise(() => {}));
  click(getButton(container, "Concerning"));
  rerender(ui(null));
  expect(getButton(container, "Concerning").getAttribute("aria-pressed")).toBe("true");
});
