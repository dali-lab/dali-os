import { expect, it } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { MemoryRouter } from "react-router";
import { CoverCard } from "~/components/ui/CoverCard";

it("gives the name its own row, wrapping to two lines, with the status under the facts", () => {
  const html = renderToStaticMarkup(
    <MemoryRouter>
      <CoverCard to="/p" cover={null} title="Hood Museum AR Tour" facts="Hood Museum of Art, 26S" status="Active" />
    </MemoryRouter>,
  );
  const heading = html.match(/<h3.*?<\/h3>/)![0];
  expect(heading).toContain("line-clamp-2");
  expect(heading).not.toContain("Active");
  expect(html.indexOf("26S")).toBeLessThan(html.indexOf("Active"));
});
