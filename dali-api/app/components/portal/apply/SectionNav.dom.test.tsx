// @vitest-environment jsdom
import { expect, it, vi } from "vitest";
import { click, getButton, renderDom } from "~/test-utils/render";
import { BackToTopButton, SectionNavMobile } from "./SectionNav";

const sections = [
  { id: "about", label: "About you", requiredCount: 2, answeredRequiredCount: 2 },
  { id: "design", label: "Design", requiredCount: 3, answeredRequiredCount: 1, color: { bg: "bg-domain-design" } },
] as never;

it("marks the section on screen, counts what is left, and jumps", () => {
  const onJump = vi.fn();
  const { container } = renderDom(<SectionNavMobile sections={sections} activeSection="design" onJump={onJump} />);
  const [about, design] = [...container.querySelectorAll("button")];
  expect(design.getAttribute("aria-current")).toBe("location");
  expect(about.getAttribute("aria-current")).toBeNull();
  expect(about.querySelector("[aria-label=Finished]")).not.toBeNull();
  expect(design.textContent).toContain("1/3");
  click(about);
  expect(onJump).toHaveBeenCalledWith("about");
});

it("ends the form with a way back up that covers nothing", () => {
  const scrollTo = vi.fn();
  vi.stubGlobal("scrollTo", scrollTo);
  const { container } = renderDom(<BackToTopButton />);
  expect(container.innerHTML).not.toContain("fixed");
  click(getButton(container, "Back to top"));
  expect(scrollTo).toHaveBeenCalledWith({ top: 0, behavior: "smooth" });
  vi.unstubAllGlobals();
});
