// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { MemoryRouter } from "react-router";

const go = vi.hoisted(() => vi.fn());
vi.mock("~/components/pixel-transition/PixelTransition", () => ({ PIXEL_LAB_HREF: "/alumni/lab", usePixelNavigate: () => go }));

import { PixelLinks } from "../PixelLinks";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let host: HTMLDivElement;
let root: Root;
const link = (label: string) => host.querySelector<HTMLAnchorElement>(`a[aria-label="${label}"]`)!;

beforeEach(async () => {
  go.mockClear();
  host = document.createElement("div");
  document.body.appendChild(host);
  root = createRoot(host);
  await act(async () => root.render(<MemoryRouter><PixelLinks /></MemoryRouter>));
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
});

describe("PixelLinks", () => {
  it("links to the closet, the DALI store and the pixel lab, in that order", () => {
    expect([...host.querySelectorAll("a")].map((a) => [a.getAttribute("aria-label"), a.getAttribute("href")])).toEqual([
      ["My closet", "/alumni/closet"],
      ["DALI store", "/alumni/welcome"],
      ["Pixel lab", "/alumni/lab"],
    ]);
  });

  it("enters the lab with the pixel transition on a plain click only", async () => {
    await act(async () => link("My closet").click());
    expect(go).not.toHaveBeenCalled();
    host.addEventListener("click", (e) => e.preventDefault());
    await act(async () => link("Pixel lab").dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true, metaKey: true })));
    expect(go).not.toHaveBeenCalled();
    await act(async () => link("Pixel lab").click());
    expect(go).toHaveBeenCalledWith("enter", "/alumni/lab", link("Pixel lab"));
  });
});
