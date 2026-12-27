import { expect, it } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { TaskCardMedia } from "../TaskCardMedia";

it("never squeezes a two-line title to fit the card", () => {
  const html = renderToStaticMarkup(<TaskCardMedia task={{ title: "Write the release notes", detail: "Due Mon", project: true }} />);
  expect(html).toMatch(/class="[^"]*line-clamp-2[^"]*shrink-0[^"]*">Write the release notes/);
  expect(html).toContain("size-icon-lg");
});
