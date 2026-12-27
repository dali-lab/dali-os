// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";

vi.mock("../sound", () => ({ playSfx: vi.fn(), startBuildup: vi.fn(), stopBuildup: vi.fn() }));

import { DROP_MS, FRAME_MS, LuckyDraw, TURN_FRAMES, TURN_MS, type DrawPrize, type DrawResult } from "../LuckyDraw";
import { DRAW_COST } from "../lucky-draw";
import { playSfx, startBuildup, stopBuildup } from "../sound";
import { STORE } from "../pixel-avatar";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let host: HTMLDivElement;
let root: Root;
let onDraw: ReturnType<typeof vi.fn<() => Promise<DrawResult>>>;
let onWin: ReturnType<typeof vi.fn<(prize: DrawPrize) => void>>;

function render(props: { coins?: number; owned?: string[]; canDraw?: boolean; prizeArt?: (p: DrawPrize) => React.ReactNode } = {}) {
  act(() =>
    root.render(
      createElement(LuckyDraw, {
        coins: props.coins ?? 500,
        owned: props.owned ?? [],
        canDraw: props.canDraw ?? true,
        onDraw,
        onWin,
        prizeArt: props.prizeArt,
      }),
    ),
  );
}

const drawButton = () => host.querySelector<HTMLButtonElement>(`[aria-label="Draw for ${DRAW_COST} coins"]`)!;
const status = () => host.querySelector("[role=status]")?.textContent;
const machine = () => host.querySelector<HTMLElement>(".ag-draw-art")!;
const popup = () => host.querySelector<HTMLElement>(".ag-draw-prize");
const money: DrawPrize = { id: "face:money", label: "Money eyes", rarity: "S" };

beforeEach(() => {
  host = document.createElement("div");
  document.body.appendChild(host);
  root = createRoot(host);
  onDraw = vi.fn();
  onWin = vi.fn();
  vi.mocked(playSfx).mockClear();
  vi.mocked(startBuildup).mockClear();
  vi.mocked(stopBuildup).mockClear();
});

afterEach(() => {
  act(() => root.unmount());
  host.remove();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe("LuckyDraw", () => {
  it("shows the odds for each rank", () => {
    render();
    const odds = [...host.querySelectorAll(".ag-draw-odds li")].map((li) => li.textContent);
    expect(odds).toEqual(["Rank S5%", "Rank A25%", "Rank B70%"]);
  });

  it("shows the idle machine before any draw", () => {
    render();
    expect(machine().dataset.sheet).toBe("turn");
    expect(machine().dataset.frame).toBe("0");
    expect(popup()).toBeNull();
  });

  it("loops the knob turn while the draw is pending", async () => {
    vi.useFakeTimers();
    onDraw.mockReturnValue(new Promise(() => {}));
    render();
    await act(async () => drawButton().click());
    expect(status()).toBe("Turning...");
    expect(drawButton().disabled).toBe(true);
    const seen = new Set<string>();
    for (let i = 0; i < TURN_FRAMES * 2; i++) {
      await act(async () => vi.advanceTimersByTime(FRAME_MS));
      seen.add(machine().dataset.frame!);
      expect(machine().dataset.sheet).toBe("turn");
    }
    expect([...seen].sort()).toEqual(["1", "2", "3", "4", "5", "6"]);
  });

  it.each([
    ["S", "drop-S"],
    ["A", "drop-A"],
    ["B", "drop-B"],
  ] as const)("drops a %s capsule from its own sheet", async (rarity, sheet) => {
    vi.useFakeTimers();
    onDraw.mockResolvedValue({ prize: { id: "face:happy", label: "Happy", rarity } });
    render();
    await act(async () => drawButton().click());
    await act(async () => vi.advanceTimersByTime(TURN_MS));
    expect(machine().dataset.sheet).toBe(sheet);
    expect(status()).toBe("Turning...");
    expect(popup()).toBeNull();
    expect(onWin).not.toHaveBeenCalled();
  });

  it("pops up the prize once the capsule lands", async () => {
    vi.useFakeTimers();
    onDraw.mockResolvedValue({ prize: money });
    render({ prizeArt: (p) => createElement("i", { "data-art": p.id }) });
    await act(async () => drawButton().click());
    await act(async () => vi.advanceTimersByTime(TURN_MS + DROP_MS));
    expect(status()).toBe("You got Money eyes! (S)");
    expect(onWin).toHaveBeenCalledWith(money);
    expect(popup()?.dataset.rarity).toBe("S");
    expect(popup()?.getAttribute("aria-label")).toBe("You got Money eyes");
    expect(popup()?.querySelector("[data-art]")?.getAttribute("data-art")).toBe("face:money");
    expect(machine().dataset.sheet).toBe("drop-S");
    expect(drawButton().disabled).toBe(false);
  });

  it("builds up music from the turn until the capsule lands", async () => {
    vi.useFakeTimers();
    onDraw.mockResolvedValue({ prize: money });
    render();
    await act(async () => drawButton().click());
    expect(startBuildup).toHaveBeenCalledTimes(1);
    vi.mocked(stopBuildup).mockClear();
    await act(async () => vi.advanceTimersByTime(TURN_MS + DROP_MS - FRAME_MS));
    expect(stopBuildup).not.toHaveBeenCalled();
    await act(async () => vi.advanceTimersByTime(FRAME_MS));
    expect(stopBuildup).toHaveBeenCalled();
  });

  it.each([
    ["S", "winS"],
    ["A", "winA"],
    ["B", "winB"],
  ] as const)("plays the %s fanfare when the prize pops up", async (rarity, sfx) => {
    vi.useFakeTimers();
    onDraw.mockResolvedValue({ prize: { id: "face:happy", label: "Happy", rarity } });
    render();
    await act(async () => drawButton().click());
    await act(async () => vi.advanceTimersByTime(TURN_MS + DROP_MS));
    expect(playSfx).toHaveBeenCalledWith(sfx);
  });

  it("stops the build-up when the draw fails or the machine goes away", async () => {
    vi.useFakeTimers();
    onDraw.mockResolvedValue({ error: "Not enough coins yet." });
    render();
    await act(async () => drawButton().click());
    vi.mocked(stopBuildup).mockClear();
    await act(async () => vi.advanceTimersByTime(TURN_MS));
    expect(stopBuildup).toHaveBeenCalled();
    onDraw.mockReturnValue(new Promise(() => {}));
    await act(async () => drawButton().click());
    vi.mocked(stopBuildup).mockClear();
    act(() => root.unmount());
    expect(stopBuildup).toHaveBeenCalled();
    root = createRoot(host);
  });

  it("closes the pop-up and keeps the result", async () => {
    vi.useFakeTimers();
    onDraw.mockResolvedValue({ prize: money });
    render();
    await act(async () => drawButton().click());
    await act(async () => vi.advanceTimersByTime(TURN_MS + DROP_MS));
    await act(async () => [...popup()!.querySelectorAll("button")].find((b) => b.textContent === "Nice!")!.click());
    expect(popup()).toBeNull();
    expect(status()).toBe("You got Money eyes! (S)");
  });

  it("skips the animation when motion is reduced", async () => {
    vi.useFakeTimers();
    vi.stubGlobal("matchMedia", (q: string) => ({ matches: q.includes("reduce") }));
    onDraw.mockResolvedValue({ prize: money });
    render();
    await act(async () => drawButton().click());
    await act(async () => vi.advanceTimersByTime(0));
    expect(onWin).toHaveBeenCalledWith(money);
    expect(popup()).not.toBeNull();
    vi.unstubAllGlobals();
  });

  it("drops no capsule when the draw fails", async () => {
    vi.useFakeTimers();
    onDraw.mockResolvedValue({ error: "Not enough coins yet." });
    render();
    await act(async () => drawButton().click());
    await act(async () => vi.advanceTimersByTime(TURN_MS + DROP_MS));
    expect(machine().dataset.sheet).toBe("turn");
    expect(machine().dataset.frame).toBe("0");
    expect(popup()).toBeNull();
    expect(onWin).not.toHaveBeenCalled();
    expect(drawButton().disabled).toBe(false);
  });

  it("can't draw without enough coins and says how many are missing", () => {
    render({ coins: DRAW_COST - 20 });
    expect(drawButton().disabled).toBe(true);
    expect(host.textContent).toContain("You need 20 more coins.");
  });

  it("can't draw before the store opens", () => {
    render({ canDraw: false });
    expect(drawButton().disabled).toBe(true);
    expect(host.textContent).not.toContain("more coins");
  });

  it("says so once everything is owned", () => {
    render({ owned: STORE.map((e) => e.id) });
    expect(drawButton().disabled).toBe(true);
    expect(status()).toBe("You own everything in the machine.");
  });
});
