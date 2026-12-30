// @vitest-environment jsdom
import { afterEach, describe, expect, it } from "vitest";
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { MemoryRouter } from "react-router";
import { PixelBoardLink } from "../PixelBoardLink";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let host: HTMLDivElement;
let root: Root;

async function render(props: { memberId: string; hasPixelBoard: boolean; isSelf: boolean }) {
  host = document.createElement("div");
  document.body.appendChild(host);
  root = createRoot(host);
  await act(async () => root.render(createElement(MemoryRouter, { initialEntries: ["/members/u2?tab=work"] }, createElement(PixelBoardLink, props))));
}

afterEach(() => {
  act(() => root.unmount());
  host.remove();
});

describe("PixelBoardLink", () => {
  it("links to the member's board in the lab, with the way back to this page", async () => {
    await render({ memberId: "u2", hasPixelBoard: true, isSelf: false });
    const link = host.querySelector("a")!;
    expect(link.textContent).toBe("Leave a note");
    expect(link.getAttribute("href")).toBe("/alumni/lab?board=u2&next=%2Fmembers%2Fu2%3Ftab%3Dwork");
  });

  it("hides for members without a pixel self", async () => {
    await render({ memberId: "u2", hasPixelBoard: false, isSelf: false });
    expect(host.querySelector("a")).toBeNull();
  });

  it("hides on your own profile", async () => {
    await render({ memberId: "u1", hasPixelBoard: true, isSelf: true });
    expect(host.querySelector("a")).toBeNull();
  });
});
