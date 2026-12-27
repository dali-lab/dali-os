// @vitest-environment jsdom
import { act } from "react";
import { describe, expect, it } from "vitest";
import { renderDom } from "~/test-utils/render";
import { ProjectCoverImage } from "~/projects/components/ProjectCoverImage";
import { ThumbImage } from "../ThumbImage";

const image = (container: HTMLElement) => container.querySelector("img");
const fail = (container: HTMLElement) => act(() => void image(container)!.dispatchEvent(new Event("error")));

describe("ThumbImage", () => {
  it("tries the small copy, the full image, then the fallback, and starts over for a new image", () => {
    const cover = (src: string) => <ThumbImage thumb="/small" src={src} fallback={<span>Cover</span>} />;
    const { container, rerender } = renderDom(cover("/full"));
    expect(image(container)!.getAttribute("src")).toBe("/small");
    fail(container);
    expect(image(container)!.getAttribute("src")).toBe("/full");
    fail(container);
    expect(container.textContent).toBe("Cover");
    rerender(cover("/new"));
    expect(image(container)!.getAttribute("src")).toBe("/small");
  });

  it("keeps the image when there is nothing to fall back to", () => {
    const { container } = renderDom(<ThumbImage src="/full" />);
    fail(container);
    expect(image(container)!.getAttribute("src")).toBe("/full");
  });
});

it("shows a project's initial when its cover can't load", () => {
  const { container } = renderDom(<ProjectCoverImage name="Atlas" imageUrl="https://x.example/a.png" className="" placeholderClassName="" />);
  fail(container);
  expect(image(container)).toBeNull();
  expect(container.textContent).toContain("A");
});
