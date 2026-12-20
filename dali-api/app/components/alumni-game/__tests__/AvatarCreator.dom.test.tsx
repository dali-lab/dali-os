// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { MemoryRouter } from "react-router";

vi.mock("~/components/ui/ColorField", () => ({ ColorField: () => null }));

import { AvatarCreator, CLOSET_SIZE, PRESS_MS, filterCards, fitScale } from "../AvatarCreator";
import { DROP_MS, TURN_MS, type DrawResult } from "../LuckyDraw";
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
let onDraw: ReturnType<typeof vi.fn<() => Promise<DrawResult>>>;

function render(props: { coins?: number; owned?: string[]; initial?: AvatarConfig | null; view?: "store" | "closet"; journeys?: boolean; startOnEarn?: boolean } = {}) {
  act(() =>
    root.render(
      createElement(MemoryRouter, null, createElement(AvatarCreator, {
        initial: props.initial === undefined ? DEFAULT_AVATAR : props.initial,
        assets,
        saving: false,
        coins: props.coins ?? 20,
        owned: props.owned ?? [],
        view: props.view,
        journeys: props.journeys,
        startOnEarn: props.startOnEarn,
        onBuy,
        onDraw,
        onSave,
      })),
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
  onDraw = vi.fn();
});

afterEach(() => {
  act(() => root.unmount());
  host.remove();
  vi.unstubAllGlobals();
});

const card = (name: string) => host.querySelector<HTMLButtonElement>(`.ag-item[aria-label="${name}"]`)!;
const cardNames = () => [...host.querySelectorAll(".ag-item")].map((c) => c.getAttribute("aria-label"));
const title = () => host.querySelector(".ag-closet-title")?.lastChild?.textContent;

describe("AvatarCreator closet", () => {
  it("shows the coin count in the top bar", () => {
    render({ coins: 35 });
    expect(host.querySelector(".ag-closet-bar [aria-label='35 coins. See how to earn more']")?.textContent).toContain("35");
  });

  it("opens a list of every way to earn coins from the coin count, with links where there's a page to go", () => {
    render({ coins: 35 });
    click("35 coins. See how to earn more");
    expect(host.querySelector(".ag-closet-tab[data-selected]")?.textContent).toBe("Earn coins");
    const rows = [...host.querySelectorAll(".ag-earn-row")];
    expect(rows.map((r) => r.querySelector(".ag-earn-label")?.textContent)).toEqual([
      "Finish a workshop or miniseries", "Get a story published", "Accept a resume review", "Accept a coffee chat",
      "Attend a workshop session", "Share a job opening", "Post a photo to the gallery", "Finish a journey step",
    ]);
    const story = rows[1];
    expect(story.querySelector(".ag-earn-coins")?.textContent).toBe("+150");
    expect(story.querySelector("a")?.getAttribute("href")).toBe("/stories");
    expect(rows[3].querySelector(".ag-earn-how")?.textContent).toBe("When someone asks you for a coffee chat, accept it.");
    expect(host.querySelector(".ag-earn-intro")?.textContent).toContain("Each one pays once a term");
    expect(rows[3].querySelector("a")).toBeNull();
    expect(rows[7].querySelector("a")).toBeNull();
    expect(host.querySelector(".ag-item")).toBeNull();
  });

  it("opens on the earning list when Lorie sends the player there, but never in the closet", () => {
    render({ startOnEarn: true });
    expect(host.querySelector(".ag-closet-tab[data-selected]")?.textContent).toBe("Earn coins");
    act(() => root.unmount());
    root = createRoot(host);
    render({ startOnEarn: true, view: "closet" });
    expect(host.querySelector(".ag-closet-tab[data-selected]")?.textContent).toBe("Colors");
  });

  it("links to journeys only when they're on for the member", () => {
    render({ journeys: true });
    click("Earn coins");
    expect([...host.querySelectorAll(".ag-earn-row")][7].querySelector("a")?.getAttribute("href")).toBe("/journeys");
  });

  it("points to the earning list when an item costs more than the member has", () => {
    render({ coins: 20 });
    click("Accessories");
    act(() => (host.querySelector(".ag-item[aria-label='Crown']") as HTMLElement).click());
    click("See how to earn coins");
    expect(host.querySelector(".ag-closet-tab[data-selected]")?.textContent).toBe("Earn coins");
  });

  it("leaves the earning list and its coin shortcut out of the closet", () => {
    render({ coins: 35, view: "closet" });
    expect([...host.querySelectorAll(".ag-closet-tab")].some((t) => t.textContent === "Earn coins")).toBe(false);
    expect(host.querySelector("button.ag-coins")).toBeNull();
  });

  it("lists Colors first and opens on it", () => {
    render();
    const tabs = [...host.querySelectorAll(".ag-closet-tab")].map((t) => t.textContent);
    expect(tabs).toEqual(["Colors", "Hair", "Tops", "Bottoms", "Shoes", "Faces", "Accessories", "Lucky draw", "Earn coins"]);
    expect(host.querySelector(".ag-closet-tab[data-selected]")?.textContent).toBe("Colors");
    expect(row("Skin color")).toBeDefined();
  });

  it("lists every category's options, free ones marked free", () => {
    render();
    click("Hair");
    expect(cardNames()).toContain("Bob");
    expect(card("Short").textContent).toContain("Free");
    expect(card("Curly twin tails").querySelector(".ag-item-price")?.textContent).toBe("850");
    expect(card("Curly twin tails").querySelector(".ag-rarity")?.textContent).toBe("S");
    expect(card("Bob").textContent).toContain("Equipped");
    click("Tops");
    expect(cardNames()).toEqual([
      "White top", "Black crewneck", "Red tee", "White tank top", "Ringer tee", "Sailor stripes", "Blouse", "Denim jacket", "Hoodie",
      "Flannel shirt", "Pinstripe vest", "Puffer jacket", "Six pack", "Six pack with black bra", "Cozy knit sweater",
      "Pink dress", "Striped dress", "Little black dress", "Polka dot dress", "Maid dress",
    ]);
    click("Next page");
    expect(cardNames()).toEqual(["Sailor dress", "White tulle dress", "Training gi"]);
    click("Previous page");
    expect(card("Black crewneck").querySelector(".ag-item-price")?.textContent).toBe("40");
    expect(card("Cozy knit sweater").querySelector(".ag-rarity")?.textContent).toBe("S");
    click("Bottoms");
    expect(cardNames()).toEqual([
      "Teal pants", "Jeans", "Cargo jeans", "Cargo joggers", "Black pants", "Khakis", "Denim shorts", "Khaki shorts", "Red shorts",
      "Denim minishorts", "Black minishorts", "Pink minishorts", "Black skirt", "Pink skirt", "Flared midi skirt", "Plaid skirt",
    ]);
    expect(card("Teal pants").textContent).toContain("Equipped");
    click("Accessories");
    expect(cardNames()).toEqual(["Nothing", "Blush", "Clown nose", "Mustache", "Beard", "Glasses", "Sunglasses", "Pixel shades", "Clown hat", "Straw hat", "Devil horns", "Angel halo", "Crown", "Devil tail", "Angel wings", "Magic staff"]);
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
    render({ coins: 90 });
    click("Accessories");
    act(() => card("Glasses").click());
    expect(button("Equip").disabled).toBe(true);
    click("Buy Glasses for 80 coins");
    expect(onBuy).toHaveBeenCalledWith(expect.objectContaining({ id: "item:glasses", price: 80 }));
  });

  it("can't buy what costs more than the coins on hand and says how many are missing", () => {
    render({ coins: 90 });
    click("Accessories");
    act(() => card("Pixel shades").click());
    expect(button("Buy Pixel shades for 700 coins").disabled).toBe(true);
    expect(host.textContent).toContain("You need 610 more coins.");
  });

  it("equips an item once the purchase comes through", () => {
    render({ coins: 100 });
    click("Accessories");
    act(() => card("Glasses").click());
    click("Buy Glasses for 80 coins");
    render({ coins: 20, owned: ["item:glasses"] });
    expect(card("Glasses").textContent).toContain("Equipped");
    click("Save changes");
    expect(onSave).toHaveBeenLastCalledWith(expect.objectContaining({ items: ["glasses"] }));
  });

  it("marks owned items and lets them be equipped and saved", () => {
    render({ owned: ["item:glasses"] });
    click("Accessories");
    expect(card("Glasses").textContent).toContain("Owned");
    act(() => card("Glasses").click());
    click("Equip");
    click("Save changes");
    expect(onSave).toHaveBeenCalledWith(expect.objectContaining({ items: ["glasses"] }));
  });

  it("lists faces by mood with the default free, and buys and saves one", () => {
    render({ coins: 300 });
    click("Faces");
    const firstPage = cardNames();
    click("Next page");
    expect([...firstPage, ...cardNames()]).toEqual([
      "Default", "Happy", "Wink", "Tongue out", "Laughing", "Kiss",
      "Lashes", "Beauty mark", "Soft smile", "Cat smile", "Sparkle eyes",
      "Sleepy", "Grumpy", "Teary", "Crying", "Nervous", "Confused", "Smug", "Furious",
      "Heart eyes", "Money eyes", "Shocked", "Dazed",
    ]);
    expect(firstPage).toHaveLength(20);
    click("Previous page");
    expect(card("Default").textContent).toContain("Equipped");
    expect([...host.querySelectorAll(".ag-filter")].map((f) => f.textContent)).toEqual(["All", "Smiley", "Cute", "Moods", "Wild", "Owned"]);
    act(() => card("Crying").click());
    click("Buy Crying for 150 coins");
    expect(onBuy).toHaveBeenCalledWith(expect.objectContaining({ id: "face:crying", price: 150 }));
    render({ coins: 80, owned: ["face:crying"] });
    click("Save changes");
    expect(onSave).toHaveBeenLastCalledWith(expect.objectContaining({ face: "crying" }));
  });

  it("shows a lucky draw prize in the mirror, ready to equip", async () => {
    vi.useFakeTimers();
    onDraw.mockResolvedValue({ prize: { id: "item:sunglasses", label: "Sunglasses", rarity: "S" } });
    render({ coins: 500 });
    click("Lucky draw");
    expect(host.querySelector(".ag-shelf-tools")).toBeNull();
    await act(async () => button("Draw for 120 coins").click());
    await act(async () => vi.advanceTimersByTime(TURN_MS + DROP_MS));
    expect(title()).toBe("Sunglasses");
    expect(host.querySelector(".ag-draw-prize .ag-draw-prize-art canvas")).not.toBeNull();
    render({ coins: 380, owned: ["item:sunglasses"] });
    click("Equip");
    click("Save changes");
    expect(onSave).toHaveBeenLastCalledWith(expect.objectContaining({ items: ["sunglasses"] }));
  });

  it("filters a category by subcategory", () => {
    render();
    click("Hair");
    const filters = [...host.querySelectorAll(".ag-filter")].map((f) => f.textContent);
    expect(filters).toEqual(["All", "Short", "Long", "Updos", "Owned"]);
    click("Updos");
    expect(cardNames()).toEqual(["Bun", "Curls", "Side ponytail", "Curly buns", "Curly twin tails"]);
    expect(button("Updos").getAttribute("aria-pressed")).toBe("true");
    click("All");
    expect(cardNames()).toHaveLength(16);
  });

  it("wears several accessories at once and swaps one that sits in the same spot", () => {
    render({ owned: ["item:glasses", "item:sunglasses", "item:halo", "item:wings"] });
    click("Accessories");
    for (const name of ["Glasses", "Angel halo", "Angel wings"]) {
      act(() => card(name).click());
      click("Equip");
    }
    expect(["Glasses", "Angel halo", "Angel wings"].every((n) => card(n).textContent?.includes("Equipped"))).toBe(true);
    act(() => card("Sunglasses").click());
    click("Equip");
    expect(card("Glasses").textContent).not.toContain("Equipped");
    act(() => card("Angel halo").click());
    click("Take off");
    expect(card("Angel halo").textContent).not.toContain("Equipped");
    click("Save changes");
    expect(onSave).toHaveBeenLastCalledWith(expect.objectContaining({ items: ["sunglasses", "wings"] }));
    act(() => card("Nothing").click());
    click("Equip");
    click("Save changes");
    expect(onSave).toHaveBeenLastCalledWith(expect.objectContaining({ items: [] }));
  });

  it("shows only owned things when Owned is on, and clears it on a new category", () => {
    render({ owned: ["item:glasses"] });
    click("Accessories");
    click("Owned");
    expect(cardNames()).toEqual(["Nothing", "Glasses"]);
    expect(button("Owned").getAttribute("aria-pressed")).toBe("true");
    click("Faces");
    click("Accessories");
    expect(button("Owned").getAttribute("aria-pressed")).toBe("false");
    expect(cardNames()).toContain("Crown");
  });

  it("opens the closet with only owned things, no lucky draw and nothing to buy", () => {
    render({ view: "closet", owned: ["hair:swept"], coins: 999 });
    expect(button("Lucky draw")).toBeUndefined();
    click("Accessories");
    expect(cardNames()).toEqual(["Nothing"]);
    expect(button("Owned")).toBeUndefined();
    click("Hair");
    expect(cardNames()).toContain("Swept up");
    expect(cardNames()).not.toContain("Cloud curls");
    expect(host.querySelector("button[aria-label^='Buy ']")).toBeNull();
  });

  it("puts things on and takes them off with one tap in the closet, stacking accessories", () => {
    render({ view: "closet", owned: ["item:glasses", "item:sunglasses", "item:halo"] });
    click("Accessories");
    act(() => card("Glasses").click());
    act(() => card("Angel halo").click());
    expect(card("Glasses").getAttribute("aria-pressed")).toBe("true");
    expect(card("Angel halo").textContent).toContain("Wearing");
    expect(card("Angel halo").querySelector(".ag-item-check")).not.toBeNull();
    act(() => card("Sunglasses").click());
    expect(card("Glasses").getAttribute("aria-pressed")).toBe("false");
    act(() => card("Angel halo").click());
    expect(card("Angel halo").getAttribute("aria-pressed")).toBe("false");
    expect(host.querySelector(".ag-closet-actions")).toBeNull();
    click("Save changes");
    expect(onSave).toHaveBeenLastCalledWith(expect.objectContaining({ items: ["sunglasses"] }));
  });

  it("lists what the avatar is wearing in the closet, one row per spot, with a way to take things off", () => {
    render({
      view: "closet",
      owned: ["item:glasses", "item:wings", "face:wink"],
      initial: { ...DEFAULT_AVATAR, face: "wink", items: ["glasses", "wings"] },
    });
    const wearing = () =>
      [...host.querySelectorAll(".ag-wearing li")].map((li) => li.querySelector(".ag-wearing-text")?.textContent);
    expect(wearing()).toEqual(["HairBob", "TopWhite top", "BottomTeal pants", "ShoesNavy sneakers", "FaceWink", "EyesGlasses", "BackAngel wings"]);
    expect(button("Take off Bob")).toBeUndefined();
    click("Take off Angel wings");
    click("Take off Wink");
    expect(wearing()).toEqual(["HairBob", "TopWhite top", "BottomTeal pants", "ShoesNavy sneakers", "FaceDefault", "EyesGlasses"]);
    click("Take off Glasses");
    expect(host.querySelector(".ag-wearing")?.textContent).toContain("No accessories on.");
    click("Save changes");
    expect(onSave).toHaveBeenLastCalledWith(expect.objectContaining({ face: "default", items: [] }));
  });

  it("shows what's being tried on in the store, and no wearing list", () => {
    render();
    click("Hair");
    act(() => card("Bob").click());
    expect(host.querySelector(".ag-closet-caption")?.textContent).toBe("Trying on");
    expect(host.querySelector(".ag-wearing")).toBeNull();
    expect(host.querySelector(".ag-closet")?.getAttribute("data-view")).toBe("store");
  });

  it("lists a training gi as one outfit, with no bottom row", () => {
    render({ view: "closet", owned: ["outfit:gi"], initial: { ...DEFAULT_AVATAR, outfit: "gi", bottom: "jeans" } });
    const wearing = [...host.querySelectorAll(".ag-wearing li")].map((li) => li.querySelector(".ag-wearing-text")?.textContent);
    expect(wearing).toEqual(["HairBob", "OutfitTraining gi", "ShoesNavy sneakers", "FaceDefault"]);
  });

  it("tries on, buys and saves a bottom, and drops the bottom from the wearing list under a dress", () => {
    render({ coins: 100, owned: ["outfit:pinkdress"] });
    click("Bottoms");
    click("Skirts");
    expect(cardNames()).toEqual(["Black skirt", "Pink skirt", "Flared midi skirt", "Plaid skirt"]);
    act(() => card("Black skirt").click());
    expect(button("Equip").disabled).toBe(true);
    click("Buy Black skirt for 150 coins");
    expect(button("Buy Black skirt for 150 coins").disabled).toBe(true);
    render({ coins: 100, owned: ["outfit:pinkdress", "bottom:jeans"] });
    click("All");
    act(() => card("Jeans").click());
    click("Equip");
    click("Tops");
    act(() => card("Pink dress").click());
    click("Equip");
    click("Save changes");
    expect(onSave).toHaveBeenLastCalledWith(expect.objectContaining({ outfit: "pinkdress", bottom: "jeans" }));
  });

  it("lists shoes by style, tries a pair on, buys it and saves it", () => {
    render({ coins: 100, owned: [] });
    click("Shoes");
    expect(cardNames()).toEqual(["Navy sneakers", "White sneakers", "Red sneakers", "Pink flats", "Brown loafers", "Brown boots", "Black boots", "Rainbow sneakers"]);
    expect(card("Navy sneakers").textContent).toContain("Equipped");
    click("Boots");
    expect(cardNames()).toEqual(["Brown boots", "Black boots"]);
    render({ coins: 100, owned: [] });
    click("Shoes");
    act(() => card("Red sneakers").click());
    expect(button("Equip").disabled).toBe(true);
    click("Buy Red sneakers for 60 coins");
    render({ coins: 40, owned: ["shoes:red"] });
    click("Shoes");
    act(() => card("Red sneakers").click());
    expect(card("Red sneakers").textContent).toContain("Equipped");
    click("Save changes");
    expect(onSave).toHaveBeenLastCalledWith(expect.objectContaining({ shoes: "red" }));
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
    expect(cardNames()).toEqual(["Nothing", "Blush", "Clown nose", "Mustache", "Beard", "Glasses", "Sunglasses", "Pixel shades", "Clown hat", "Straw hat", "Devil horns", "Angel halo", "Crown", "Devil tail", "Angel wings", "Magic staff"]);
  });

  it("shows each item's price under it, with no name text, and the name on hover", () => {
    render();
    click("Accessories");
    expect(card("Glasses").querySelector(".ag-item-price")?.textContent).toBe("80");
    expect(card("Glasses").querySelector(".ag-rarity")?.textContent).toBe("B");
    expect(card("Sunglasses").querySelector(".ag-rarity")?.textContent).toBe("A");
    expect(card("Pixel shades").querySelector(".ag-rarity")?.textContent).toBe("S");
    expect(card("Nothing").querySelector(".ag-rarity")).toBeNull();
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
    expect(card("White top").disabled).toBe(false);
    click("Accessories");
    expect(host.textContent).toContain("The store opens in the lab.");
    expect(host.querySelector("[aria-label='20 coins']")).toBeNull();
    const locked = card("Glasses is locked");
    expect(locked.disabled).toBe(true);
    expect(locked.querySelector(".ag-item-price")?.getAttribute("data-kind")).toBe("locked");
    expect(locked.querySelector(".ag-item-price")?.textContent).toBe("80");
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
          onDraw,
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
