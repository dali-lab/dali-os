// @vitest-environment jsdom
import { describe, it, expect, afterEach, vi } from "vitest";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { MemoryRouter } from "react-router";
import { Menu } from "./Menu";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let container: HTMLDivElement;
let root: Root;
afterEach(() => {
  act(() => root.unmount());
  container.remove();
});

function openMenu() {
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
  act(() =>
    root.render(
      <MemoryRouter>
        <Menu trigger={<button type="button">Open</button>} ariaLabel="Actions">
          <Menu.Item>Rename</Menu.Item>
          <Menu.Item shortcut="⌥ click">Beside</Menu.Item>
          <Menu.Item destructive icon={<i data-testid="del-icon" />}>Delete</Menu.Item>
          <Menu.Item icon={<i data-testid="plain-icon" />}>Plain</Menu.Item>
          <Menu.LinkItem to="/x">Open page</Menu.LinkItem>
        </Menu>
      </MemoryRouter>,
    ),
  );
  act(() => (container.querySelector("button") as HTMLButtonElement).click());
  return [...document.body.querySelectorAll<HTMLElement>("[role='menuitem']")];
}

describe("Menu rows", () => {
  it("use the os row shape", () => {
    const rows = openMenu();
    expect(rows).toHaveLength(5);
    for (const row of rows) {
      expect(row.classList.contains("rounded-md")).toBe(true);
      expect(row.classList.contains("min-h-[32px]")).toBe(true);
    }
  });

  it("scroll with the page unless the menu is pinned", () => {
    openMenu();
    expect(document.body.querySelector<HTMLElement>("[role=menu]")!.style.position).toBe("absolute");
  });

  it("colour a destructive row with the destructive token and nothing else", () => {
    const del = openMenu()[2];
    expect(del.classList.contains("text-destructive")).toBe(true);
    expect(del.classList.contains("text-foreground")).toBe(false);
    expect(del.className).not.toContain("red-600");
  });

  it("sets a destructive row apart with a line, not a tint at rest", () => {
    const rows = openMenu();
    expect(rows[2].classList.contains("os-menu-danger")).toBe(true);
    expect(rows[2].className).not.toMatch(/(?:^|\s)bg-destructive/);
    expect(rows[0].classList.contains("os-menu-danger")).toBe(false);
  });

  it("tints a destructive row's icon red and a plain row's icon grey", () => {
    openMenu();
    expect(document.querySelector("[data-testid='del-icon']")!.parentElement!.classList.contains("text-destructive")).toBe(true);
    expect(document.querySelector("[data-testid='plain-icon']")!.parentElement!.classList.contains("text-muted-foreground")).toBe(true);
  });

  it("give a plain row and a link row the same colour", () => {
    const [rename, , , , link] = openMenu();
    expect(rename.classList.contains("text-foreground")).toBe(true);
    expect(link.classList.contains("text-foreground")).toBe(true);
  });

  it("show a shortcut hint only on the row that has one", () => {
    const [rename, beside] = openMenu();
    expect(beside.textContent).toContain("⌥ click");
    expect(beside.textContent).toContain("Beside");
    expect(rename.textContent).toBe("Rename");
  });
});

describe("Menu.Sub and checked rows", () => {
  function openWithSub(onPick: () => void) {
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
    act(() =>
      root.render(
        <MemoryRouter>
          <Menu trigger={<button type="button">Open</button>} ariaLabel="Actions">
            <Menu.Item>Plain</Menu.Item>
            <Menu.Sub label="Arrange">
              <Menu.Item shortcut="⌘]" onSelect={onPick}>Bring forward</Menu.Item>
              <Menu.Item checked>Current</Menu.Item>
            </Menu.Sub>
          </Menu>
        </MemoryRouter>,
      ),
    );
    act(() => (container.querySelector("button") as HTMLButtonElement).click());
  }
  const sub = () => [...document.body.querySelectorAll<HTMLElement>("[role='menuitem'][aria-haspopup]")][0];

  it("opens the second panel on click and shows it beside the row", () => {
    openWithSub(() => {});
    expect(document.body.querySelector("[data-menu-sub]")).toBeNull();
    expect(sub().getAttribute("aria-expanded")).toBe("false");
    act(() => sub().click());
    expect(sub().getAttribute("aria-expanded")).toBe("true");
    expect(document.body.querySelector("[data-menu-sub]")!.textContent).toContain("Bring forward");
  });

  const hover = (pointerType: string) =>
    act(() => void sub().dispatchEvent(new PointerEvent("pointerover", { bubbles: true, pointerType })));

  it("opens on mouse hover", () => {
    openWithSub(() => {});
    hover("mouse");
    expect(document.body.querySelector("[data-menu-sub]")).not.toBeNull();
  });

  it("stays open when a mouse clicks the row it just hovered", () => {
    openWithSub(() => {});
    hover("mouse");
    act(() => sub().click());
    expect(document.body.querySelector("[data-menu-sub]")).not.toBeNull();
  });

  it("opens from the right arrow key", () => {
    openWithSub(() => {});
    act(() => void sub().dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowRight", bubbles: true, cancelable: true })));
    expect(document.body.querySelector("[data-menu-sub]")).not.toBeNull();
  });

  it("stays open after a touch tap, which sends pointer enter, mouse enter and click together", () => {
    openWithSub(() => {});
    hover("touch");
    act(() => void sub().dispatchEvent(new MouseEvent("mouseover", { bubbles: true })));
    act(() => sub().click());
    expect(sub().getAttribute("aria-expanded")).toBe("true");
    expect(document.body.querySelector("[data-menu-sub]")).not.toBeNull();
    hover("touch");
    act(() => sub().click());
    expect(document.body.querySelector("[data-menu-sub]")).toBeNull();
  });

  it("closes when the mouse leaves the row but not when a touch leaves", () => {
    openWithSub(() => {});
    act(() => sub().click());
    const leave = (pointerType: string) =>
      act(() => void sub().dispatchEvent(new PointerEvent("pointerout", { bubbles: true, pointerType, relatedTarget: document.body })));
    leave("touch");
    expect(document.body.querySelector("[data-menu-sub]")).not.toBeNull();
    leave("mouse");
    expect(document.body.querySelector("[data-menu-sub]")).toBeNull();
  });

  it("runs a submenu row and closes the whole menu", () => {
    const pick = vi.fn();
    openWithSub(pick);
    act(() => sub().click());
    const item = [...document.body.querySelectorAll<HTMLElement>("[data-menu-sub] [role^='menuitem']")].find((r) => r.textContent?.startsWith("Bring forward"))!;
    expect(item.textContent).toContain("⌘]");
    act(() => item.click());
    expect(pick).toHaveBeenCalled();
    expect(document.body.querySelector("[role=menu]")).toBeNull();
  });

  it("keeps the menu open for a press inside the submenu and marks checked rows", () => {
    openWithSub(() => {});
    act(() => sub().click());
    const panel = document.body.querySelector("[data-menu-sub]")!;
    act(() => void panel.dispatchEvent(new MouseEvent("mousedown", { bubbles: true, cancelable: true })));
    act(() => void panel.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true })));
    expect(document.body.querySelector("[data-menu-sub]")).not.toBeNull();
    const checked = panel.querySelector("[aria-checked=true]")!;
    expect(checked.getAttribute("role")).toBe("menuitemcheckbox");
    expect(checked.textContent).toBe("Current");
  });

  it("closes the submenu with the left arrow", () => {
    openWithSub(() => {});
    act(() => sub().click());
    const panel = document.body.querySelector("[data-menu-sub]")!;
    act(() => void panel.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowLeft", bubbles: true, cancelable: true })));
    expect(document.body.querySelector("[data-menu-sub]")).toBeNull();
  });
});
