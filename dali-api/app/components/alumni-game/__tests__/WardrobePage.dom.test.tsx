// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { MemoryRouter } from "react-router";

vi.mock("../GameAudio", () => ({
  GameAudio: ({ music }: { music?: string }) => createElement("div", { "data-testid": "audio", "data-music": music }),
}));
vi.mock("../AvatarCreator", () => ({ AvatarCreator: () => null }));
vi.mock("../assets", () => ({ AVATAR_ASSETS: {} }));
vi.mock("~/components/pixel-transition/PixelTransition", () => ({ usePixelNavigate: () => vi.fn() }));

import { WardrobePage } from "../WardrobePage";
import type { WardrobeData } from "~/alumni/lib/avatar-wardrobe.server";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let host: HTMLDivElement;
let root: Root;

beforeEach(() => {
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
});

afterEach(() => {
  act(() => root.unmount());
  host.remove();
});

const data = { avatar: null, next: null, coins: 0, owned: [] } as unknown as WardrobeData;

function music(view: "store" | "closet") {
  act(() => root.render(createElement(MemoryRouter, null, createElement(WardrobePage, { data, view }))));
  return host.querySelector("[data-testid=audio]")?.getAttribute("data-music");
}

describe("WardrobePage music", () => {
  it("plays the store tune in the store", () => {
    expect(music("store")).toBe("store");
  });

  it("plays the cozy home tune in the closet", () => {
    expect(music("closet")).toBe("home");
  });
});
