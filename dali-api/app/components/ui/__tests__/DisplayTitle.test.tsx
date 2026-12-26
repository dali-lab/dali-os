import { expect, it } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { DisplayTitle } from "~/components/ui/DisplayTitle";

it("is an h2 in the display face unless the page asks for another level", () => {
  expect(renderToStaticMarkup(<DisplayTitle size="card">Design</DisplayTitle>)).toBe('<h2 class="os-display os-display--card">Design</h2>');
  expect(renderToStaticMarkup(<DisplayTitle as="h1" size="page" className="mt-2">Everything DALI</DisplayTitle>)).toBe(
    '<h1 class="os-display os-display--page mt-2">Everything DALI</h1>',
  );
});
