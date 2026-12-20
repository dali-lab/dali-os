// @vitest-environment jsdom
import { act } from "react";
import { expect, it } from "vitest";
import { renderDom } from "~/test-utils/render";
import { ThumbImage } from "../ThumbImage";

it("tries the full image before the fallback and resets for a new cover", () => {
  const cover = (src: string) => <ThumbImage thumb="/small" src={src} fallback={<span>Cover</span>} />;
  const { container, rerender } = renderDom(cover("/full"));
  const image = () => container.querySelector("img")!;
  const fail = () => act(() => { image().dispatchEvent(new Event("error")); });
  expect(image().getAttribute("src")).toBe("/small");
  fail();
  expect(image().getAttribute("src")).toBe("/full");
  fail();
  expect(container.textContent).toBe("Cover");
  rerender(cover("/new"));
  expect(image().getAttribute("src")).toBe("/small");
});
