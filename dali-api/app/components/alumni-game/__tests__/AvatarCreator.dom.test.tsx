// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";

vi.mock("~/components/ui/ColorField", () => ({ ColorField: () => null }));

import { AvatarCreator, CLOSET_SIZE, PRESS_MS, filterCards, fitScale } from "../AvatarCreator";
import { DEFAULT_AVATAR, type AvatarAssets, type AvatarConfig, type StoreEntry } from "../pixel-avatar";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const assets = {
  base: "b",
  walkDown: "d",
  walkSide: "s",
  walkUp: "u",
  sit: { down: "d", up: "u", left: "l", right: "r" },
  hair: {},
  hairSide: {},
  hairBack: {},
  items: { glasses: { front: "gf", side: "gs" }, sunglasses: { front: "sf", side: "ss" }, blush: { front: "bf", side: "bs" } },
} as AvatarAssets;

let host: HTMLDivElement;
let root: Root;
let onBuy: ReturnType<typeof vi.fn<(e: StoreEntry) => void>>;
let onSave: ReturnType<typeof vi.fn<(c: AvatarConfig) => void>>;

function render(props: { coins?: number; owned?: string[]; initial?: AvatarConfig | null } = {}) {
  act(() =>
    root.render(
      createElement(AvatarCreator, {
        initial: props.initial === undefined ? DEFAULT_AVATAR : props.initial,
        assets,
        saving: false,
        coins: props.coins ?? 20,
        owned: props.owned ?? [],
        onBuy,
        onSave,
      }),
    ),
  );
}

const button = (label: string) =>
  [...host.querySelectorAll("button")].find((b) => b.getAttribute("aria-label") === label || b.textContent === label)!;
const click = (label: string) => act(() => button(label).click());
const row = (legend: string) =>
  [...host.querySelectorAll("fieldset")].find((f) => f.querySelector("legend")?.textContent === legend)!;
const choices = (legend: string) => [...row(legend).querySelectorAll("[role=radio]")].map((b) => b.getAttribute("aria-label"));

beforeEach(() => {
  vi.stubGlobal("Image", class { set src(_: string) {} });
  host = document.createElement("div");
  document.body.appendChild(host);
  root = createRoot(host);
  onBuy = vi.fn();
  onSave = vi.fn();
});

afterEach(() => {
  act(() => root.unmount());
  host.remove();
  vi.unstubAllGlobals();
});

const card = (name: string) => host.querySelector<HTMLButtonElement>(`.ag-item[aria-label="${name}"]`)!;
const cardNames = () => [...host.querySelectorAll(".ag-item")].map((c) => c.getAttribute("aria-label"));
const title = () => host.querySelector(".ag-closet-title")?.textContent;

describe("AvatarCreator closet", () => {
  it("shows the coin count in the top bar", () => {
    render({ coins: 35 });
    expect(host.querySelector(".ag-closet-bar [aria-label='35 coins']")?.textContent).toContain("35");
  });

  it("lists Colors first and opens on it", () => {
    render();
    const tabs = [...host.querySelectorAll(".ag-closet-tab")].map((t) => t.textContent);
    expect(tabs).toEqual(["Colors", "Hair", "Tops", "Accessories"]);
    expect(host.querySelector(".ag-closet-tab[data-selected]")?.textContent).toBe("Colors");
    expect(row("Skin color")).toBeDefined();
  });

  it("lists every category's options, free ones marked free", () => {
    render();
    click("Hair");
    expect(cardNames()).toContain("Bob");
    expect(card("Short").textContent).toContain("Free");
    expect(card("Bob").textContent).toContain("Equipped");
    click("Tops");
    expect(cardNames()).toEqual(["DALI white"]);
    click("Accessories");
    expect(cardNames()).toEqual(["Nothing", "Blush", "Glasses", "Sunglasses"]);
  });

  it("shows the avatar by default and the picked item's name once one is selected", () => {
    render();
    click("Hair");
    expect(title()).toBeUndefined();
    act(() => card("Bob").click());
    expect(title()).toBe("Bob");
    expect(card("Bob").getAttribute("aria-pressed")).toBe("true");
  });

  it("puts a hair color picker under a selected hairstyle", () => {
    render();
    click("Hair");
    act(() => card("Bob").click());
    expect(row("Hair color")).toBeDefined();
    act(() => (row("Hair color").querySelector("[aria-label=Black]") as HTMLButtonElement).click());
    click("Save changes");
    expect(onSave).toHaveBeenLastCalledWith(expect.objectContaining({ hairColor: "black" }));
  });

  it("previews without equipping until Equip is pressed", () => {
    render();
    click("Hair");
    act(() => card("Short").click());
    click("Save changes");
    expect(onSave).toHaveBeenLastCalledWith(expect.objectContaining({ hairstyle: DEFAULT_AVATAR.hairstyle }));
    click("Equip");
    const equip = host.querySelector<HTMLButtonElement>(".ag-closet-actions button")!;
    expect(equip.textContent).toBe("Equipped");
    expect(equip.disabled).toBe(true);
    click("Save changes");
    expect(onSave).toHaveBeenLastCalledWith(expect.objectContaining({ hairstyle: "short" }));
  });

  it("can't equip an item that isn't owned, and buys it for coins", () => {
    render({ coins: 12 });
    click("Accessories");
    act(() => card("Glasses").click());
    expect(button("Equip").disabled).toBe(true);
    click("Buy Glasses for 10 coins");
    expect(onBuy).toHaveBeenCalledWith(expect.objectContaining({ id: "item:glasses", price: 10 }));
  });

  it("can't buy what costs more than the coins on hand and says how many are missing", () => {
    render({ coins: 12 });
    click("Accessories");
    act(() => card("Sunglasses").click());
    expect(button("Buy Sunglasses for 15 coins").disabled).toBe(true);
    expect(host.textContent).toContain("You need 3 more coins.");
  });

  it("equips an item once the purchase comes through", () => {
    render({ coins: 20 });
    click("Accessories");
    act(() => card("Glasses").click());
    click("Buy Glasses for 10 coins");
    render({ coins: 10, owned: ["item:glasses"] });
    expect(card("Glasses").textContent).toContain("Equipped");
    click("Save changes");
    expect(onSave).toHaveBeenLastCalledWith(expect.objectContaining({ item: "glasses" }));
  });

  it("marks owned items and lets them be equipped and saved", () => {
    render({ owned: ["item:glasses"] });
    click("Accessories");
    expect(card("Glasses").textContent).toContain("Owned");
    act(() => card("Glasses").click());
    click("Equip");
    click("Save changes");
    expect(onSave).toHaveBeenCalledWith(expect.objectContaining({ item: "glasses" }));
  });

  it("filters a category by subcategory", () => {
    render();
    click("Hair");
    const filters = [...host.querySelectorAll(".ag-filter")].map((f) => f.textContent);
    expect(filters).toEqual(["All", "Short", "Long", "Updos"]);
    click("Updos");
    expect(cardNames()).toEqual(["Bun", "Curls"]);
    expect(button("Updos").getAttribute("aria-pressed")).toBe("true");
    click("All");
    expect(cardNames()).toHaveLength(9);
  });

  it("searches the current category by name and says when nothing matches", () => {
    render();
    click("Accessories");
    const search = host.querySelector<HTMLInputElement>("input[aria-label='Search accessories']")!;
    const type = (value: string) =>
      act(() => {
        Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(search, value);
        search.dispatchEvent(new Event("input", { bubbles: true }));
      });
    type("sun");
    expect(cardNames()).toEqual(["Sunglasses"]);
    type("zebra");
    expect(cardNames()).toEqual([]);
    expect(host.textContent).toContain('No accessories match "zebra".');
  });

  it("clears the search and filter when switching category", () => {
    render();
    click("Hair");
    click("Long");
    click("Accessories");
    expect(host.querySelector(".ag-filter[data-selected]")?.textContent).toBe("All");
    expect(cardNames()).toEqual(["Nothing", "Blush", "Glasses", "Sunglasses"]);
  });

  it("shows each item's price under it, with no name text, and the name on hover", () => {
    render();
    click("Accessories");
    expect(card("Glasses").querySelector(".ag-item-price")?.textContent).toBe("10");
    expect(card("Glasses").getAttribute("title")).toBe("Glasses");
    expect(card("Glasses").textContent).not.toContain("Glasses");
  });

  it("keeps skin, eye and hair color under Colors", () => {
    render();
    click("Colors");
    expect(host.querySelectorAll(".ag-item")).toHaveLength(0);
    expect(row("Skin color")).toBeDefined();
    expect(row("Eye color")).toBeDefined();
    expect(row("Hair color")).toBeDefined();
  });

  it("shows the color groups without naming the picked color", () => {
    render();
    expect(row("Hair color").querySelector(".ag-color-name")).toBeNull();
    expect(row("Hair color").textContent).not.toContain("Black");
    act(() => (row("Hair color").querySelector("[aria-label=Brown]") as HTMLButtonElement).click());
    expect(row("Hair color").querySelector("[aria-label=Brown]")?.getAttribute("aria-checked")).toBe("true");
  });

  it("turns the avatar with the arrows", () => {
    render();
    expect(() => {
      click("Turn right");
      click("Turn left");
      click("Turn left");
    }).not.toThrow();
  });

  it("locks paid items for a first-time member, still showing the item under the lock, with no coins", () => {
    render({ initial: null });
    click("Tops");
    expect(card("DALI white").disabled).toBe(false);
    click("Accessories");
    expect(host.textContent).toContain("The store opens in the lab.");
    expect(host.querySelector("[aria-label='20 coins']")).toBeNull();
    const locked = card("Glasses is locked");
    expect(locked.disabled).toBe(true);
    expect(locked.querySelector(".ag-item-price")?.getAttribute("data-kind")).toBe("locked");
    expect(locked.querySelector(".ag-item-price")?.textContent).toBe("10");
    expect(locked.querySelector(".ag-item-art")?.children.length).toBeGreaterThan(1);
    expect(locked.querySelector(".ag-item-art .ag-item-lock")).not.toBeNull();
    act(() => locked.click());
    expect(title()).toBeUndefined();
    expect(host.querySelector("[aria-label^='Buy ']")).toBeNull();
    expect(button("That's me!")).toBeDefined();
  });

  it("colors each letter of DALI in the title and keeps the words readable", () => {
    act(() =>
      root.render(
        createElement(AvatarCreator, {
          initial: DEFAULT_AVATAR,
          assets,
          saving: false,
          coins: 20,
          owned: [],
          title: "DALI store",
          onBuy,
          onSave,
        }),
      ),
    );
    const h1 = host.querySelector("h1")!;
    expect(h1.textContent).toBe("DALI store");
    expect([...h1.querySelectorAll(".ag-dali-letter")].map((l) => l.textContent)).toEqual(["D", "A", "L", "I"]);
  });

  it("holds a button pressed briefly after a click, and never a disabled one", () => {
    vi.useFakeTimers();
    render({ coins: 0 });
    const tab = button("Tops");
    act(() => tab.dispatchEvent(new Event("pointerdown", { bubbles: true })));
    expect(tab.hasAttribute("data-pressed")).toBe(true);
    act(() => vi.advanceTimersByTime(PRESS_MS));
    expect(tab.hasAttribute("data-pressed")).toBe(false);
    click("Accessories");
    act(() => card("Glasses").click());
    const equip = button("Equip");
    expect(equip.disabled).toBe(true);
    act(() => equip.dispatchEvent(new Event("pointerdown", { bubbles: true })));
    expect(equip.hasAttribute("data-pressed")).toBe(false);
    vi.useRealTimers();
  });

  it("does not lock anything once the avatar is saved", () => {
    render();
    click("Tops");
    expect(host.querySelector("[data-locked]")).toBeNull();
  });
});

describe("fitScale", () => {
  it("zooms the closet up on big screens and down on small laptops, keeping its shape", () => {
    expect(fitScale(2560, 1600)).toBeCloseTo(Math.min(2400 / CLOSET_SIZE.width, 1552 / CLOSET_SIZE.height), 2);
    expect(fitScale(1440, 900)).toBeLessThanOrEqual(1);
    expect(fitScale(1280, 720)).toBeLessThan(0.9);
  });

  it("keeps a margin on both sides when the width is what limits it", () => {
    expect(fitScale(1560, 2000)).toBe(1);
  });

  it("is limited by whichever side runs out first", () => {
    expect(fitScale(3000, 900)).toBe(fitScale(5000, 900));
    expect(fitScale(1400, 3000)).toBe(fitScale(1400, 5000));
  });

  it("keeps the stacked layout at natural size on narrow screens and never shrinks past readable", () => {
    expect(fitScale(800, 1200)).toBe(1);
    expect(fitScale(950, 300)).toBe(0.55);
  });

  it("applies the zoom to the closet and follows window resizes", () => {
    vi.stubGlobal("innerWidth", 2848);
    vi.stubGlobal("innerHeight", 1668);
    render();
    const closet = host.querySelector<HTMLElement>(".ag-closet")!;
    expect(closet.style.zoom).toBe(String(fitScale(2848, 1668)));
    vi.stubGlobal("innerWidth", 1560);
    vi.stubGlobal("innerHeight", 858);
    act(() => window.dispatchEvent(new Event("resize")));
    expect(closet.style.zoom).toBe("1");
  });
});

describe("filterCards", () => {
  const cards = [
    { id: "item:none", kind: "item" as const, key: "none", label: "Nothing", price: 0 },
    { id: "item:blush", kind: "item" as const, key: "blush", label: "Blush", price: 5, group: "face" },
    { id: "item:glasses", kind: "item" as const, key: "glasses", label: "Glasses", price: 10, group: "glasses" },
  ];

  it("keeps items with no subcategory under every filter", () => {
    expect(filterCards(cards, "glasses", "").map((c) => c.key)).toEqual(["none", "glasses"]);
  });

  it("matches names case-insensitively and ignores surrounding spaces", () => {
    expect(filterCards(cards, "all", "  GLA ").map((c) => c.key)).toEqual(["glasses"]);
  });
});
