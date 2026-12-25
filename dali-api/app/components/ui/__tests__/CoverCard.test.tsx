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
  const heading = html.match(/<h2.*?<\/h2>/)![0];
  expect(heading).toContain("line-clamp-2");
  expect(heading).not.toContain("Active");
  expect(html.indexOf("26S")).toBeLessThan(html.indexOf("Active"));
});

it("puts the menu above the card's link, and leaves room for it beside the name", () => {
  const render = (menu?: React.ReactNode) =>
    renderToStaticMarkup(
      <MemoryRouter>
        <CoverCard to="/p" cover={null} title="Standard" menu={menu} />
      </MemoryRouter>,
    );
  const html = render(<button type="button">Actions</button>);
  expect(html).toMatch(/<div class="[^"]*z-10[^"]*"><button type="button">Actions/);
  expect(html.match(/<a .*?<\/a>/)![0]).not.toContain("Actions");
  expect(html).toContain("pr-14");
  expect(render()).not.toContain("pr-14");
});
