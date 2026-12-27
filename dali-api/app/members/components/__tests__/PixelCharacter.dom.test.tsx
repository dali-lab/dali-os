// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";

const frames = vi.hoisted(() => Array.from({ length: 9 }, (_, i) => ({ id: `idle-${i}` })));
vi.mock("~/components/alumni-game/assets", () => ({ AVATAR_ASSETS: {} }));
vi.mock("~/components/alumni-game/pixel-avatar", async (importActual) => ({
  ...(await importActual<typeof import("~/components/alumni-game/pixel-avatar")>()),
  buildIdleFrames: vi.fn(async () => frames),
}));

import { buildIdleFrames, DEFAULT_AVATAR, FRAME_VIEW, IDLE_FRAME_MS } from "~/components/alumni-game/pixel-avatar";
import { PixelCharacter } from "../PixelCharacter";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let host: HTMLDivElement;
let root: Root;
let mounted: boolean;
const drawImage = vi.fn();
const drawn = () => drawImage.mock.calls.map(([frame]) => (frame as { id: string }).id);

const render = async (config = DEFAULT_AVATAR) => {
  await act(async () => root.render(<PixelCharacter config={config} name="Ada" />));
  await act(async () => {
    await vi.dynamicImportSettled();
  });
};

beforeEach(() => {
  vi.useFakeTimers();
  vi.mocked(buildIdleFrames).mockClear();
  drawImage.mockClear();
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue({ drawImage, clearRect: vi.fn() } as unknown as CanvasRenderingContext2D);
  host = document.createElement("div");
  root = createRoot(host);
  mounted = true;
});

afterEach(() => {
  if (mounted) act(() => root.unmount());
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("PixelCharacter", () => {
  it("names the character and plays every idle frame, cropped to the body", async () => {
    await render();
    const canvas = host.querySelector("canvas")!;
    expect(canvas.getAttribute("aria-label")).toBe("Ada's pixel character");
    expect([canvas.width, canvas.height]).toEqual([FRAME_VIEW.w, FRAME_VIEW.h]);
    act(() => vi.advanceTimersByTime(IDLE_FRAME_MS * 9));
    expect(new Set(drawn())).toEqual(new Set(frames.map((f) => f.id)));
    expect(drawImage.mock.calls[0]!.slice(1, 5)).toEqual([FRAME_VIEW.x, FRAME_VIEW.y, FRAME_VIEW.w, FRAME_VIEW.h]);
  });

  it("holds the first frame when reduced motion is on", async () => {
    vi.stubGlobal("matchMedia", () => ({ matches: true }));
    await render();
    act(() => vi.advanceTimersByTime(IDLE_FRAME_MS * 9));
    expect(drawn()).toEqual(["idle-0"]);
  });

  it("rebuilds only when the look changes", async () => {
    await render();
    await render({ ...DEFAULT_AVATAR });
    expect(buildIdleFrames).toHaveBeenCalledTimes(1);
    await render({ ...DEFAULT_AVATAR, hairColor: "blonde" });
    expect(buildIdleFrames).toHaveBeenCalledTimes(2);
  });

  it("stops drawing once it leaves the page", async () => {
    await render();
    act(() => root.unmount());
    mounted = false;
    drawImage.mockClear();
    vi.advanceTimersByTime(IDLE_FRAME_MS * 9);
    expect(drawImage).not.toHaveBeenCalled();
  });
});
