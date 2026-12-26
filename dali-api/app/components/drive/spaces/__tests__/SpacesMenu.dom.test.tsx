// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import type { SpacesColumnData } from "~/drive/lib/space-ui";
import type { SpacesColumnProps } from "../SpacesColumn";
import { SpacesMenu, activeSpaceName } from "../SpacesMenu";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const DATA: SpacesColumnData = {
  showCore: true,
  projects: [{ id: "p1", name: "Bike Share", iconEmoji: null }],
  allProjectsCount: 3,
  courses: [{ id: "c1", name: "Intro to Design", iconEmoji: null }],
  allCoursesCount: 2,
  pastCount: 5,
};

let container: HTMLDivElement;
let root: Root;

async function mount() {
  const handlers = { onHome: vi.fn(), onSpace: vi.fn(), onPast: vi.fn(), onTrash: vi.fn() };
  const props: SpacesColumnProps = { data: DATA, active: { kind: "lab" }, ...handlers };
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
  await act(async () => root.render(createElement(SpacesMenu, props)));
  return handlers;
}

const button = () => container.querySelector<HTMLElement>('[data-testid="drive-spaces-menu"]')!;
const dialog = () => document.querySelector('[role="dialog"]');
const row = (id: string) => dialog()!.querySelector<HTMLElement>(`[data-testid="drive-space-${id}"]`)!;
const click = (el: HTMLElement) => act(async () => el.click());

afterEach(() => {
  act(() => root?.unmount());
  container?.remove();
});

describe("SpacesMenu", () => {
  it("names the open space on its button and keeps the list closed until pressed", async () => {
    await mount();
    expect(button().textContent).toBe("Lab");
    expect(dialog()).toBeNull();
    await click(button());
    expect(row("lab").getAttribute("aria-current")).toBe("page");
  });

  it.each([
    ["home", "onHome"],
    ["project-p1", "onSpace"],
    ["past", "onPast"],
    ["trash", "onTrash"],
  ] as const)("opens %s and closes the list", async (id, handler) => {
    const handlers = await mount();
    await click(button());
    await click(row(id));
    expect(handlers[handler]).toHaveBeenCalledTimes(1);
    if (handler === "onSpace") expect(handlers.onSpace).toHaveBeenCalledWith({ kind: "project", id: "p1" });
    expect(dialog()).toBeNull();
  });
});

describe("activeSpaceName", () => {
  it.each([
    [{ kind: "home" }, "Home"],
    [{ kind: "project", id: "p1" }, "Bike Share"],
    [{ kind: "course", id: "c1" }, "Intro to Design"],
    [{ kind: "project", id: "not-listed" }, "Spaces"],
    [{ kind: "other" }, "Spaces"],
  ] as const)("%o reads %s", (active, name) => {
    expect(activeSpaceName(active, DATA)).toBe(name);
  });
});
