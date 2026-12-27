import { expect, it } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { Masthead } from "~/components/Masthead";

const html = renderToStaticMarkup(<Masthead eyebrow="Friday, December 25, 2026" title="Everything DALI" actions={<button type="button">Write</button>} />);

it("is the page's h1 in the display face, under its date", () => {
  expect(html).toMatch(/<h1 class="os-display os-display--page[^"]*">Everything DALI<\/h1>/);
  expect(html.indexOf("December")).toBeLessThan(html.indexOf("<h1"));
});

it("gives the buttons a place of their own after the title, never on top of it", () => {
  expect(html.indexOf("Write")).toBeGreaterThan(html.indexOf("</h1>"));
  expect(html).not.toMatch(/absolute|fixed/);
  expect(renderToStaticMarkup(<Masthead title="Everything DALI" />)).not.toContain("justify-center");
});
