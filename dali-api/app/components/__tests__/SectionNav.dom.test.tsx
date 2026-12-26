// @vitest-environment jsdom
import { beforeEach, expect, it, vi } from "vitest";
import { renderDom } from "~/test-utils/render";
import { NavSection, SectionNavLayout } from "../SectionNav";

beforeEach(() => {
  vi.stubGlobal("IntersectionObserver", class { observe() {} disconnect() {} });
});

const nav = (side?: "left" | "right") => {
  const { container } = renderDom(
    <SectionNavLayout label="Sections" side={side}>
      <NavSection id="a" title="Details">one</NavSection>
      <NavSection id="b" title="Sign-up">two</NavSection>
    </SectionNavLayout>,
  );
  return container.querySelector("nav")!;
};

it("lists the page's sections in order", () => {
  expect([...nav().querySelectorAll("button")].map((b) => b.textContent)).toEqual(["Details", "Sign-up"]);
});

it("sits before the content, or after it with side right", () => {
  expect(nav().className).not.toContain("order-2");
  expect(nav("right").className).toContain("lg:order-2");
});

it("stays under the page header, and stops each section there too", () => {
  const el = nav();
  expect(el.className).toMatch(/lg:top-\[calc\(var\(--os-shell-header-h/);
  const section = document.querySelector("#a")!;
  expect(section.className).toMatch(/(^| )scroll-mt-\[calc\(var\(--spacing-os-topbar\)\+var\(--os-shell-header-h/);
  expect(section.className).toMatch(/md:scroll-mt-\[calc\(var\(--os-shell-header-h/);
});
