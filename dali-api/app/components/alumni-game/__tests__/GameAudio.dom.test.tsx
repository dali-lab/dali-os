// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";

const audio = vi.hoisted(() => ({ playSfx: vi.fn(), startMusic: vi.fn(), stopMusic: vi.fn() }));
vi.mock("../sound", async (importActual) => ({ ...(await importActual<typeof import("../sound")>()), ...audio }));

import { GameAudio } from "../GameAudio";
import { getAudioSettings, resetAudioForTests, type TrackName } from "../sound";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let host: HTMLDivElement;
let root: Root;

function render(music?: TrackName, extra: string = "") {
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
    render(undefined, '<button id="a">Go</button><button id="b" data-sfx="coin">Buy</button><a id="c" href="#x">x</a>');
    act(() => host.querySelector<HTMLButtonElement>("#a")!.click());
    act(() => host.querySelector<HTMLButtonElement>("#b")!.click());
    act(() => host.querySelector<HTMLAnchorElement>("#c")!.click());
    expect(audio.playSfx.mock.calls).toEqual([["click"], ["coin"], ["click"]]);
  });

  it("stays quiet for buttons that opt out, for aria-disabled ones and for plain text", () => {
    render(undefined, '<button id="a" data-sfx="none">a</button><button id="b" aria-disabled="true">b</button><p id="c">c</p>');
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
    render("lab");
    expect(audio.startMusic).not.toHaveBeenCalled();
    act(() => window.dispatchEvent(new Event("pointerdown")));
    act(() => window.dispatchEvent(new Event("keydown")));
    expect(audio.startMusic).toHaveBeenCalledTimes(1);
    expect(audio.startMusic).toHaveBeenCalledWith("lab");
  });

  it("starts right away on a page opened after the member has already clicked", () => {
    vi.stubGlobal("navigator", { ...navigator, userActivation: { hasBeenActive: true } });
    render("store");
    vi.unstubAllGlobals();
    expect(audio.startMusic).toHaveBeenCalledTimes(1);
    expect(audio.startMusic).toHaveBeenCalledWith("store");
    act(() => window.dispatchEvent(new Event("pointerdown")));
    expect(audio.startMusic).toHaveBeenCalledTimes(1);
  });

  it("switches to the new track right away when the page changes it", () => {
    vi.stubGlobal("navigator", { ...navigator, userActivation: { hasBeenActive: true } });
    render("store");
    act(() => root.render(createElement(GameAudio, { music: "home" })));
    vi.unstubAllGlobals();
    expect(audio.stopMusic).toHaveBeenCalled();
    expect(audio.startMusic).toHaveBeenLastCalledWith("home");
  });

  it("waits for a click when the music is turned off", () => {
    vi.stubGlobal("navigator", { ...navigator, userActivation: { hasBeenActive: true } });
    window.localStorage.setItem("dali-lab-audio", JSON.stringify({ music: false }));
    resetAudioForTests();
    render("store");
    vi.unstubAllGlobals();
    expect(audio.startMusic).not.toHaveBeenCalled();
  });

  it("plays the page's own track, on start and when turned back on", () => {
    render("store");
    act(() => window.dispatchEvent(new Event("pointerdown")));
    expect(audio.startMusic).toHaveBeenLastCalledWith("store");
    act(() => toggle("Music").click());
    act(() => toggle("Music").click());
    expect(audio.startMusic).toHaveBeenLastCalledWith("store");
  });

  it("stops the music when leaving the page", () => {
    render("lab");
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
    render("lab");
    act(() => toggle("Music").click());
    expect(toggle("Music").getAttribute("aria-pressed")).toBe("false");
    act(() => window.dispatchEvent(new Event("pointerdown")));
    expect(audio.startMusic).not.toHaveBeenCalled();
    act(() => toggle("Music").click());
    expect(audio.startMusic).toHaveBeenCalledTimes(1);
  });
});
