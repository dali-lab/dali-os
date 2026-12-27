// @vitest-environment jsdom
import { describe, expect, it } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { MemoryRouter } from "react-router";
import { APP_CSS, contrast, over, rgb } from "~/__tests__/guards/lib/contrast";
import { CARD_COLORS } from "~/components/cover/CoverPattern";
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
  expect(render()).not.toContain("z-10");
});

it("opens from anywhere on the card, the picture included", () => {
  const holder = document.createElement("div");
  holder.innerHTML = renderToStaticMarkup(
    <MemoryRouter>
      <CoverCard to="/p" cover={null} title="Hood" facts="Museum" status="Active" menu={<i />} action={<b />} />
    </MemoryRouter>,
  );
  const link = holder.querySelector("a")!;
  expect(link.className).toContain("after:inset-0");
  for (let el: HTMLElement = link.parentElement!; el.tagName !== "ARTICLE"; el = el.parentElement!)
    expect(el.className).not.toMatch(/(^| )(relative|absolute|fixed|sticky)( |$)/);
});

it("shrinks the picture, not the words, when it fills a short row", () => {
  const html = renderToStaticMarkup(
    <MemoryRouter>
      <CoverCard fill to="/p" cover={<i />} title="Hood" facts="Hood Museum" status="Active" />
    </MemoryRouter>,
  );
  expect(html).toMatch(/<div class="[^"]*min-h-0 flex-1[^"]*"><i>/);
  expect(html).toMatch(/<div class="[^"]*shrink-0[^"]*"><div class="[^"]*"><h2/);
  expect(html).not.toContain("min-h-24");
});

describe("a color card", () => {
  const card = (props: { action?: React.ReactNode; to?: string } = { to: "/r" }) =>
    renderToStaticMarkup(
      <MemoryRouter>
        <CoverCard variant="color" color="forest" cover={<i />} title="Engineering" facts="Set up your environment." status="Draft" {...props} />
      </MemoryRouter>,
    );

  it("takes its color, a display name, three lines of facts and a cover at the side", () => {
    const html = card();
    expect(html).toContain("background-color:var(--art-forest)");
    expect(html).toMatch(/<h2 class="os-display os-display--card/);
    expect(html).toMatch(/<p data-slot="facts" class="line-clamp-3/);
    expect(html.indexOf("Engineering")).toBeLessThan(html.indexOf("<i>"));
  });

  it("points on with an arrow, or shows its action instead", () => {
    expect(card()).toContain('data-slot="arrow"');
    const html = card({ to: "/r", action: <button type="button">Sign up</button> });
    expect(html).not.toContain('data-slot="arrow"');
    expect(html).toMatch(/z-10"><button type="button">Sign up/);
  });

  it("keeps its link above the picture, and under its action", () => {
    expect(card({ to: "/r" })).toMatch(/<a class="[^"]*after:z-\[1\]/);
    expect(card({ to: "/r", action: <button type="button">Sign up</button> })).toMatch(/z-10"><button/);
  });

  it("is a still preview with nowhere to go", () => {
    expect(card({})).not.toMatch(/<a |<button/);
  });

  it("keeps its facts readable on every color someone can pick", () => {
    const share = Number(APP_CSS.match(/\[data-slot="facts"\] \{\s*color: color-mix\(in srgb, var\(--os-on-art-ink\) (\d+)%/)![1]) / 100;
    for (const { id } of CARD_COLORS) {
      const ground = rgb(APP_CSS.match(new RegExp(`--art-${id}:\\s*(#[0-9a-f]{6})`))![1]!);
      expect(contrast(over([255, 255, 255], share, ground), ground), id).toBeGreaterThanOrEqual(4.5);
    }
  });
});
