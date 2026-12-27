// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";

const sprites = vi.hoisted(() => {
  const strip = (name: string, n: number) =>
    Array.from({ length: n }, (_, i) => Object.assign(document.createElement("canvas"), { id: `${name}-${i}` }));
  return {
    frames: strip("idle", 9),
    walkDown: strip("down", 8),
    walkSide: strip("side", 9),
    walkUp: strip("up", 9),
    sit: { down: strip("sd", 1), up: strip("su", 1), left: strip("sl", 1), right: strip("sr", 1) },
  };
});

vi.mock("~/components/ui/ColorField", () => ({ ColorField: () => null }));
vi.mock("../pixel-avatar", async (importActual) => ({
  ...(await importActual<typeof import("../pixel-avatar")>()),
  buildAvatarSprite: vi.fn(async () => sprites),
}));

import { AvatarCreator } from "../AvatarCreator";
import { DEFAULT_AVATAR, IDLE_FRAME_MS, WALK_FRAME_MS, type AvatarAssets } from "../pixel-avatar";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let host: HTMLDivElement;
let root: Root;
const drawImage = vi.fn();
const scale = vi.fn();

beforeEach(() => {
  vi.useFakeTimers();
  drawImage.mockClear();
  scale.mockClear();
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue({
    drawImage,
    scale,
    clearRect: vi.fn(),
    save: vi.fn(),
    restore: vi.fn(),
    translate: vi.fn(),
  } as unknown as CanvasRenderingContext2D);
  host = document.createElement("div");
  root = createRoot(host);
});

afterEach(() => {
  act(() => root.unmount());
  vi.useRealTimers();
  vi.restoreAllMocks();
});

async function render() {
  await act(async () => {
    root.render(
      createElement(AvatarCreator, {
        initial: DEFAULT_AVATAR,
        assets: { hair: {}, hairSide: {}, hairBack: {} } as unknown as AvatarAssets,
        saving: false,
        coins: 0,
        owned: [],
        onBuy: vi.fn(),
        onDraw: vi.fn(),
        onSave: vi.fn(),
      }),
    );
  });
}

async function turn(label: string) {
  await act(async () => {
    host.querySelector<HTMLButtonElement>(`[aria-label="${label}"]`)!.click();
  });
}

const drawn = () => new Set(drawImage.mock.calls.map(([img]) => (img as HTMLCanvasElement).id.split("-")[0]));

describe("AvatarCreator preview", () => {
  it("plays the idle animation facing front", async () => {
    await render();
    act(() => vi.advanceTimersByTime(IDLE_FRAME_MS * 9));
    expect(drawn()).toEqual(new Set(["idle"]));
    expect(new Set(drawImage.mock.calls.map(([img]) => img)).size).toBeGreaterThan(1);
  });

  it("walks in place facing right, back and left, mirrored for left", async () => {
    await render();
    await turn("Turn right");
    drawImage.mockClear();
    act(() => vi.advanceTimersByTime(WALK_FRAME_MS * 9));
    expect(drawn()).toEqual(new Set(["side"]));
    expect(scale).not.toHaveBeenCalled();

    await turn("Turn right");
    drawImage.mockClear();
    act(() => vi.advanceTimersByTime(WALK_FRAME_MS * 9));
    expect(drawn()).toEqual(new Set(["up"]));

    await turn("Turn right");
    drawImage.mockClear();
    act(() => vi.advanceTimersByTime(WALK_FRAME_MS * 9));
    expect(drawn()).toEqual(new Set(["side"]));
    expect(scale).toHaveBeenCalledWith(-1, 1);
  });

  it("holds the first frame when reduced motion is on", async () => {
    vi.stubGlobal("matchMedia", () => ({ matches: true }));
    await render();
    act(() => vi.advanceTimersByTime(IDLE_FRAME_MS * 9));
    expect(drawImage.mock.calls.map(([img]) => (img as HTMLCanvasElement).id)).toEqual(["idle-0"]);
    vi.unstubAllGlobals();
  });
});
