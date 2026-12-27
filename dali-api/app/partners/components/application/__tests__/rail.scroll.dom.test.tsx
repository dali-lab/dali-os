// @vitest-environment jsdom
import { expect, it } from "vitest";
import { renderDom } from "~/test-utils/render";
import { DetailsLayout, RailGroup } from "../rail";

it("keeps the section list and a section's title below the page header", () => {
  const { container } = renderDom(<DetailsLayout><RailGroup title="Status">Open</RailGroup></DetailsLayout>);
  expect(container.querySelector("nav")!.className).toMatch(/md:top-\[[^\]]*--os-shell-header-h/);
  const section = container.querySelector("section")!.className;
  expect(section).toMatch(/(^| )scroll-mt-\[[^\]]*--spacing-os-topbar[^\]]*--os-shell-header-h/);
  expect(section).toMatch(/md:scroll-mt-\[[^\]]*--os-shell-header-h/);
});
