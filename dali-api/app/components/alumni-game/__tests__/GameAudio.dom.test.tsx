// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";

const audio = vi.hoisted(() => ({ playSfx: vi.fn(), startMusic: vi.fn(), stopMusic: vi.fn() }));
vi.mock("../sound", async (importActual) => ({ ...(await importActual<typeof import("../sound")>()), ...audio }));

import { GameAudio } from "../GameAudio";
import { getAudioSettings, resetAudioForTests } from "../sound";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let host: HTMLDivElement;
let root: Root;

function render(music = false, extra: string = "") {
  host.innerHTML = "";
  const page = document.createElement("main");
  page.className = "ag-page";
  page.innerHTML = extra;
  const mount = document.createElement("div");
  page.append(mount);
  host.append(page);
  root = createRoot(mount);
  act(() => root.render(createElement(GameAudio, { music })));
}

const toggle = (label: string) => host.querySelector<HTMLButtonElement>(`[aria-label='${label}']`)!;

beforeEach(() => {
  window.localStorage.clear();
  resetAudioForTests();
  Object.values(audio).forEach((f) => f.mockClear());
  host = document.createElement("div");
  document.body.append(host);
});

afterEach(() => {
  act(() => root.unmount());
  host.remove();
});

describe("GameAudio", () => {
  it("clicks for any button in the game page, or the sound the button names", () => {
    render(false, '<button id="a">Go</button><button id="b" data-sfx="coin">Buy</button><a id="c" href="#x">x</a>');
    act(() => host.querySelector<HTMLButtonElement>("#a")!.click());
    act(() => host.querySelector<HTMLButtonElement>("#b")!.click());
    act(() => host.querySelector<HTMLAnchorElement>("#c")!.click());
    expect(audio.playSfx.mock.calls).toEqual([["click"], ["coin"], ["click"]]);
  });

  it("stays quiet for buttons that opt out, for aria-disabled ones and for plain text", () => {
    render(false, '<button id="a" data-sfx="none">a</button><button id="b" aria-disabled="true">b</button><p id="c">c</p>');
    for (const id of ["a", "b", "c"]) act(() => host.querySelector<HTMLElement>(`#${id}`)!.click());
    expect(audio.playSfx).not.toHaveBeenCalled();
  });

  it("ignores clicks outside the game page", () => {
    render();
    const outside = document.createElement("button");
    document.body.append(outside);
    act(() => outside.click());
    outside.remove();
    expect(audio.playSfx).not.toHaveBeenCalled();
  });

  it("only offers the music toggle where there is music", () => {
    render();
    expect(toggle("Music")).toBeNull();
    expect(toggle("Sound effects")).not.toBeNull();
  });

  it("starts the music on the first click or key press, once", () => {
    render(true);
    expect(audio.startMusic).not.toHaveBeenCalled();
    act(() => window.dispatchEvent(new Event("pointerdown")));
    act(() => window.dispatchEvent(new Event("keydown")));
    expect(audio.startMusic).toHaveBeenCalledTimes(1);
  });

  it("stops the music when leaving the page", () => {
    render(true);
    act(() => root.unmount());
    expect(audio.stopMusic).toHaveBeenCalled();
    root = createRoot(document.createElement("div"));
  });

  it("turns sound effects off and back on, with a click to confirm, and remembers it", () => {
    render();
    act(() => toggle("Sound effects").click());
    expect(toggle("Sound effects").getAttribute("aria-pressed")).toBe("false");
    expect(getAudioSettings().sfx).toBe(false);
    expect(audio.playSfx).not.toHaveBeenCalled();
    act(() => toggle("Sound effects").click());
    expect(audio.playSfx).toHaveBeenCalledWith("click");
    expect(JSON.parse(window.localStorage.getItem("dali-lab-audio")!)).toEqual({ sfx: true, music: true });
  });

  it("turns music off and on, starting it right away", () => {
    render(true);
    act(() => toggle("Music").click());
    expect(toggle("Music").getAttribute("aria-pressed")).toBe("false");
    act(() => window.dispatchEvent(new Event("pointerdown")));
    expect(audio.startMusic).not.toHaveBeenCalled();
    act(() => toggle("Music").click());
    expect(audio.startMusic).toHaveBeenCalledTimes(1);
  });
});
