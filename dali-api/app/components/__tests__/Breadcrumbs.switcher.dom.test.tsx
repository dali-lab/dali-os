// @vitest-environment jsdom
import { afterEach, describe, expect, it } from "vitest";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { MemoryRouter } from "react-router";
import { CrumbSwitcher, trailEntries } from "~/components/Breadcrumbs";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let container: HTMLDivElement;
let root: Root;
afterEach(() => {
  act(() => root.unmount());
  container.remove();
});

function openSwitcher() {
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
  act(() =>
    root.render(
      <MemoryRouter>
        <CrumbSwitcher
          label="Board"
          siblings={[
            { label: "Board", to: "/p/board", current: true },
            { label: "Files", to: "/p/files" },
          ]}
        />
      </MemoryRouter>,
    ),
  );
  const trigger = container.querySelector("button")!;
  act(() => trigger.click());
  return trigger;
}

describe("CrumbSwitcher", () => {
  it("marks focus and the current sibling with the os accent, never coral", () => {
    const trigger = openSwitcher();
    expect(trigger.className).toContain("ring-ring");
    expect(document.body.innerHTML).not.toContain("accent-coral");
    expect(document.body.querySelector("svg.text-os-accent-ink")).not.toBeNull();
  });

  it("draws its rows like every other menu row", () => {
    openSwitcher();
    const rows = [...document.body.querySelectorAll<HTMLElement>("[role='menuitem']")];
    expect(rows).toHaveLength(2);
    for (const row of rows) {
      expect(row.classList.contains("rounded-md")).toBe(true);
      expect(row.classList.contains("min-h-[32px]")).toBe(true);
      expect(row.classList.contains("hover:bg-muted")).toBe(true);
    }
    expect(rows[0].classList.contains("text-foreground")).toBe(true);
    expect(rows[1].classList.contains("text-muted-foreground")).toBe(true);
  });
});

describe("a long trail", () => {
  it("folds every parent into one entry on a phone, and only the middle elsewhere", () => {
    const trail = ["Partners", "Organizations", "Acme", "Contacts", "Ada"].map((label) => ({ label }));
    const shape = (narrow: boolean) => trailEntries(trail, narrow).map((e) => (Array.isArray(e) ? e.map((c) => c.label) : e.label));
    expect(shape(true)).toEqual([["Partners", "Organizations", "Acme", "Contacts"], "Ada"]);
    expect(shape(false).filter(Array.isArray)).toHaveLength(1);
    expect(shape(false)[0]).toBe("Partners");
    expect(trailEntries(trail.slice(0, 2), true)).toEqual(trail.slice(0, 2));
  });

  it("cuts a switcher's long name short instead of pushing the bar wide", () => {
    const trigger = openSwitcher();
    expect(trigger.querySelector("span")!.className).toContain("truncate");
    expect(trigger.classList.contains("max-w-full")).toBe(true);
  });
});
