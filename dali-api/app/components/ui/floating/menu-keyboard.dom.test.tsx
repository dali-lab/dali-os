// @vitest-environment jsdom
import { act } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { click, getButton, renderDom } from "~/test-utils/render";
import { ContextMenu } from "./ContextMenu";
import { Menu } from "./Menu";

beforeEach(() => vi.stubGlobal("ResizeObserver", class { observe() {} unobserve() {} disconnect() {} }));
const settle = () => act(async () => void (await new Promise((r) => setTimeout(r, 40))));
const press = async (key: string) => {
  const e = new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true });
  act(() => void document.activeElement!.dispatchEvent(e));
  await settle();
  return e;
};
const focused = () => document.activeElement?.textContent;
const rows = () => [...document.querySelectorAll('[role="menuitem"]')];

const items = (
  <>
    <Menu.Item>Rename</Menu.Item>
    <Menu.Item>Archive</Menu.Item>
    <Menu.Sub label="Move to">
      <Menu.Item>Inbox</Menu.Item>
      <Menu.Item>Later</Menu.Item>
      <Menu.Item>Trash</Menu.Item>
    </Menu.Sub>
  </>
);

async function openMenu() {
  renderDom(<Menu trigger={<button type="button">More</button>} ariaLabel="Actions">{items}</Menu>);
  act(() => getButton(document, "More").focus());
  click(getButton(document, "More"));
  await settle();
}

describe("letters in an open menu", () => {
  it("go to the row that starts with them, and not to the page's shortcuts", async () => {
    const shortcut = vi.fn();
    document.addEventListener("keydown", shortcut);
    await openMenu();
    await press("a");
    document.removeEventListener("keydown", shortcut);
    expect(focused()).toBe("Archive");
    expect(shortcut).not.toHaveBeenCalled();
  });

  it("work in a right-click menu", async () => {
    renderDom(<ContextMenu items={items} ariaLabel="Actions"><div id="row">Row</div></ContextMenu>);
    act(() => void document.querySelector("#row")!.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true })));
    await settle();
    await press("a");
    expect(focused()).toBe("Archive");
  });

  it("work in a submenu, with Home and End", async () => {
    await openMenu();
    await press("m");
    expect(focused()).toBe("Move to");
    await press("ArrowRight");
    expect(focused()).toBe("Inbox");
    await press("End");
    expect(focused()).toBe("Trash");
    await press("Home");
    expect(focused()).toBe("Inbox");
    await press("l");
    expect(focused()).toBe("Later");
  });
});

describe("Tab in an open menu", () => {
  it("closes it and goes back to its button", async () => {
    await openMenu();
    expect((await press("Tab")).defaultPrevented).toBe(true);
    expect(rows()).toHaveLength(0);
    expect(focused()).toBe("More");
  });
});

it("a search box in a submenu keeps letters, Home and End", async () => {
  renderDom(
    <Menu trigger={<button type="button">More</button>} ariaLabel="Actions">
      <Menu.Sub label="Epic">
        <input aria-label="Search epics" />
        <Menu.Item>Billing</Menu.Item>
      </Menu.Sub>
    </Menu>,
  );
  act(() => getButton(document, "More").focus());
  click(getButton(document, "More"));
  await settle();
  await press("e");
  await press("ArrowRight");
  const box = document.querySelector<HTMLInputElement>("input")!;
  act(() => box.focus());
  for (const key of ["b", "Home", "End"]) {
    const e = await press(key);
    expect(document.activeElement).toBe(box);
    expect(e.defaultPrevented).toBe(false);
  }
});
