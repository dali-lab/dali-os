// @vitest-environment jsdom
import { act } from "react";
import { describe, it, expect, vi } from "vitest";
import { PANE_BLEED_TOP_CLASS, PANE_GUTTER_CLASS } from "~/components/shell/pane-gutter";

vi.mock("react-router", () => ({ useSubmit: () => vi.fn() }));
vi.mock("~/lib/db.server", () => ({ prisma: {} }));
vi.mock("~/components/cover/GeneratedArt", () => ({ GeneratedArt: () => <div /> }));
vi.mock("~/projects/components/ProjectCoverModal", () => ({ ProjectCoverModal: () => null }));
vi.mock("~/projects/components/ProjectIconPicker", () => ({ ProjectIconPicker: () => null, ProjectIconDialog: () => null }));
const menuRows: string[] = [];
vi.mock("~/components/shell/page-bar-slot", () => ({
  PageBarMenuItems: ({ items }: { items: { label: string }[] }) => {
    menuRows.splice(0, menuRows.length, ...items.map((i) => i.label));
    return null;
  },
}));
vi.mock("~/components/ProjectIcon", () => ({ ProjectIcon: () => null }));

import { click, renderDom, typeInto } from "~/test-utils/render";
import { ProjectHeader } from "../ProjectHeader";

const project = {
  id: "p1",
  name: "Atlas",
  status: "Active",
  iconEmoji: null,
  imageUrl: null,
  imageUrlResolved: null,
  terms: [{ code: "26F" }],
  domains: [],
  derivedDomains: [],
  termCount: 1,
  actualTermCount: 1,
  maintenancePlan: null,
} as never;

const mount = (canEdit = false) =>
  renderDom(
    <ProjectHeader project={project} partnerNames={[]} canEdit={canEdit} />,
  );

describe("ProjectHeader band", () => {
  it("runs edge to edge with square corners under the top bar", () => {
    const header = mount().container.querySelector<HTMLElement>('[data-testid="project-band"]')!;
    for (const c of PANE_BLEED_TOP_CLASS.split(" ")) expect(header.classList.contains(c)).toBe(true);
    expect(header.className).not.toContain("rounded");
    expect(header.className).toContain("lg:px-16");
  });

  it("cancels exactly the gutter the routed page adds", () => {
    const gutter = PANE_GUTTER_CLASS.split(" ").filter((c) => /(^|:)p[xt]-/.test(c));
    expect(PANE_BLEED_TOP_CLASS.split(" ").sort()).toEqual(gutter.map((c) => c.replace(/(^|:)p([xt])-/, "$1-m$2-")).sort());
  });

  it.each([true, false])("keeps the name a heading (can rename: %s)", (canEdit) => {
    const { container } = mount(canEdit);
    const h1 = container.querySelector("h1")!;
    expect(h1.getAttribute("role")).toBeNull();
    expect(h1.querySelector("button")?.title).toBe(canEdit ? "Rename project" : undefined);
  });

  it("offers Add icon and Change cover in the page menu, only to editors", () => {
    menuRows.length = 0;
    mount();
    expect(menuRows).toEqual([]);
    const { container } = mount(true);
    expect(menuRows).toEqual(["Add icon", "Change cover"]);
    expect(container.textContent).not.toContain("Add icon");
    expect(container.textContent).not.toContain("Change cover");
  });

  it("keeps the name open when Enter accepts a word from an input method", () => {
    const { container } = mount(true);
    click(container.querySelector('[title="Rename project"]')!);
    const input = container.querySelector<HTMLInputElement>('[aria-label="Project name"]')!;
    typeInto(input, "\u5730\u56f3");
    const enter = (init: KeyboardEventInit) =>
      act(() => void input.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true, ...init })));
    enter({ isComposing: true });
    expect(container.querySelector('[aria-label="Project name"]')).not.toBeNull();
    enter({});
    expect(container.querySelector('[aria-label="Project name"]')).toBeNull();
  });
});
