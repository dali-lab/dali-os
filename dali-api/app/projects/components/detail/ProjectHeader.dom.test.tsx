// @vitest-environment jsdom
import { describe, it, expect, vi } from "vitest";

type Row = { label: string; onSelect: () => void };
const menu = vi.hoisted(() => ({ rows: [] as Row[] }));
const submit = vi.hoisted(() => vi.fn());
const menuRow = (label: string) => menu.rows.find((r) => r.label === label);
vi.mock("~/components/shell/page-bar-slot", () => ({
  PageBarMenuItems: ({ items }: { items: Row[] }) => {
    useEffect(() => {
      menu.rows = items;
      return () => void (menu.rows = []);
    }, [items]);
    return null;
  },
}));

vi.mock("react-router", async (orig) => ({
  ...(await orig<typeof import("react-router")>()),
  useSubmit: () => submit,
  Link: ({ to, children }: { to: string; children: React.ReactNode }) => <a href={to}>{children}</a>,
}));

vi.mock("~/projects/components/ProjectCoverModal", () => ({ ProjectCoverModal: () => <div data-testid="cover-modal" /> }));
vi.mock("~/projects/components/ProjectIconPicker", () => ({
  ProjectIconPicker: () => <button type="button">icon</button>,
  ProjectIconDialog: () => <div data-testid="icon-dialog" />,
}));

import { act, useEffect } from "react";
import { renderDom, typeInto } from "~/test-utils/render";
import { ProjectHeader } from "./ProjectHeader";
import type { LoaderData } from "./types";

const project = {
  id: "p1",
  name: "Atlas",
  summary: null,
  status: "Active",
  iconEmoji: null,
  imageUrlResolved: null,
  terms: [{ code: "26F" }],
  termCount: 1,
  actualTermCount: 1,
  domains: [],
  derivedDomains: [],
  maintenancePlan: null,
} as unknown as LoaderData["project"];

describe("ProjectHeader", () => {
  it("shows the project name and terms", () => {
    const { container } = renderDom(<ProjectHeader project={project} partnerNames={[]} canEdit={false} />);
    expect(container.textContent).toContain("Atlas");
    expect(container.textContent).toContain("26F");
  });

  it("only offers rename to editors", () => {
    const readOnly = renderDom(<ProjectHeader project={project} partnerNames={[]} canEdit={false} />);
    const editable = renderDom(<ProjectHeader project={project} partnerNames={[]} canEdit />);
    const count = (el: HTMLElement) => el.querySelectorAll("button, input, [role=button]").length;
    expect(count(editable.container)).toBeGreaterThan(count(readOnly.container));
  });

  it("renders the band with title, partner, terms and the team", () => {
    const { container } = renderDom(
      <ProjectHeader
        project={project}
        partnerNames={["Outing Club"]}
        canEdit={false}
        people={[{ userId: "u1", name: "Ada Lovelace", photoUrl: null }]}
      />,
    );
    const band = container.querySelector('[data-testid="project-band"]')!;
    expect(band.querySelector("h1")!.textContent).toBe("Atlas");
    expect(band.textContent).toContain("Outing Club, 26F");
    expect(band.querySelector("[aria-label='Ada Lovelace']")!.textContent).toBe("A");
  });

  it("spaces the team avatars apart so every name can be read", () => {
    const { container } = renderDom(
      <ProjectHeader
        project={project}
        partnerNames={[]}
        canEdit
        people={[
          { userId: "u1", name: "Ada Lovelace", photoUrl: null },
          { userId: "u2", name: "Mira Chen", photoUrl: null },
        ]}
      />,
    );
    const stack = [...container.querySelectorAll("div")].find((d) => d.textContent === "AM")!;
    expect(stack.className).not.toContain("-space-x");
  });

  it("paints the band from tokens and names the roles", () => {
    const withRoles = { ...project, domains: [{ id: "d1", name: "Design" }] } as unknown as LoaderData["project"];
    const { container } = renderDom(<ProjectHeader project={withRoles} partnerNames={[]} canEdit={false} />);
    const band = container.querySelector('[data-testid="project-band"]') as HTMLElement;
    expect(band.className).toContain("bg-os-band");
    expect(band.className).toContain("text-os-on-band");
    expect(band.style.backgroundColor).toBe("");
    const chip = Array.from(band.querySelectorAll("span")).find((n) => n.textContent === "Design")!;
    expect(chip.className).toContain("border-os-band-line");
    expect(chip.className).toContain("bg-os-band-chip");
    expect(band.outerHTML).not.toMatch(/#[0-9a-f]{3,8}\b/i);
  });

  it("falls back to generated art with no cover", () => {
    const { container } = renderDom(<ProjectHeader project={project} partnerNames={[]} canEdit={false} />);
    expect(container.querySelector('[data-testid="generated-art"]')).not.toBeNull();
    expect(container.querySelector("img")).toBeNull();
  });

  it("shows an uploaded image as before", () => {
    const withImage = { ...project, imageUrl: "uploads/a.webp", imageUrlResolved: "https://img.example/a.webp" } as unknown as LoaderData["project"];
    const { container } = renderDom(<ProjectHeader project={withImage} partnerNames={[]} canEdit={false} />);
    expect(container.querySelector("img")!.getAttribute("src")).toBe("https://img.example/a.webp");
    expect(container.querySelector('[data-testid="generated-art"]')).toBeNull();
  });

  it("draws a pattern cover with its card color", () => {
    const withPattern = { ...project, imageUrl: "pattern:poster?c=plum", imageUrlResolved: null } as unknown as LoaderData["project"];
    const { container } = renderDom(<ProjectHeader project={withPattern} partnerNames={[]} canEdit={false} />);
    const band = container.querySelector('[data-testid="project-band"]') as HTMLElement;
    expect(band.style.backgroundColor).toBe("var(--art-plum)");
    expect(band.querySelector("svg")).not.toBeNull();
    expect(container.querySelector('[data-testid="generated-art"]')).toBeNull();
    expect(container.querySelector("img")).toBeNull();
  });

  it("uses the default card color for a bare pattern cover", () => {
    const withPattern = { ...project, imageUrl: "pattern:poster" } as unknown as LoaderData["project"];
    const { container } = renderDom(<ProjectHeader project={withPattern} partnerNames={[]} canEdit={false} />);
    expect((container.querySelector('[data-testid="project-band"]') as HTMLElement).style.backgroundColor).toBe("var(--art-ink)");
  });

  it("treats a malformed pattern as no cover", () => {
    const bad = { ...project, imageUrl: "pattern:nope" } as unknown as LoaderData["project"];
    const { container } = renderDom(<ProjectHeader project={bad} partnerNames={[]} canEdit={false} />);
    expect(container.querySelector('[data-testid="generated-art"]')).not.toBeNull();
  });

  it("offers the cover picker only to editors", () => {
    const viewer = renderDom(<ProjectHeader project={project} partnerNames={[]} canEdit={false} />);
    expect(menuRow("Change cover")).toBeUndefined();
    viewer.unmount();
    const editor = renderDom(<ProjectHeader project={project} partnerNames={[]} canEdit />);
    expect(editor.container.querySelector('[data-testid="cover-modal"]')).toBeNull();
    act(() => menuRow("Change cover")!.onSelect());
    expect(editor.container.querySelector('[data-testid="cover-modal"]')).not.toBeNull();
    act(() => menuRow("Add icon")!.onSelect());
    expect(editor.container.querySelector('[data-testid="icon-dialog"]')).not.toBeNull();
  });

  describe("summary", () => {
    const mount = (summary: string | null, canEdit = true) =>
      renderDom(<ProjectHeader project={{ ...project, summary }} partnerNames={[]} canEdit={canEdit} />).container;
    const button = (c: HTMLElement, label: string) => [...c.querySelectorAll("button")].find((b) => b.textContent === label)!;
    const field = (c: HTMLElement) => c.querySelector<HTMLInputElement>('input[aria-label="Summary"]')!;
    const press = (el: HTMLElement, key: string) =>
      act(() => void el.dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true })));

    it("shows the line to everyone and offers to add one only to editors", () => {
      expect(mount("A map for rangers", false).textContent).toContain("A map for rangers");
      expect(mount(null, false).textContent).not.toContain("summary");
      expect(button(mount(null), "Add a one-line summary")).toBeDefined();
    });

    it("saves on Enter, not on Escape or when nothing changed", () => {
      submit.mockClear();
      const c = mount("Old");
      act(() => button(c, "Old").click());
      expect(field(c).maxLength).toBe(140);
      press(field(c), "Enter");
      act(() => button(c, "Old").click());
      typeInto(field(c), "New");
      press(field(c), "Escape");
      expect(submit).not.toHaveBeenCalled();
      act(() => button(c, "Old").click());
      typeInto(field(c), " New ");
      press(field(c), "Enter");
      expect(submit).toHaveBeenCalledExactlyOnceWith({ intent: "summary", summary: "New" }, { method: "post" });
    });
  });
});
