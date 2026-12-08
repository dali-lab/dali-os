import { describe, expect, it } from "vitest";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { SearchInput } from "~/components/ui/SearchInput";

describe("SearchInput leading slot", () => {
  it("draws the plain field with a search glyph by default", () => {
    const html = renderToStaticMarkup(createElement(SearchInput, { placeholder: "Find" }));
    expect(html).toContain("lucide-search");
    expect(html).toContain('placeholder="Find"');
  });

  it("puts the leading node at the start of the field in place of the glyph", () => {
    const html = renderToStaticMarkup(
      createElement(SearchInput, { placeholder: "Name", leading: createElement("span", null, "Boston") }),
    );
    expect(html).not.toContain("lucide-search");
    expect(html.indexOf("Boston")).toBeLessThan(html.indexOf("<input"));
    expect(html).toContain('placeholder="Name"');
  });
});

describe("SearchInput variants", () => {
  const html = (props: Record<string, unknown>) => renderToStaticMarkup(createElement(SearchInput, props));

  it("keeps the card surface by default", () => {
    expect(html({})).toContain("bg-card");
    expect(html({})).toContain("h-9");
  });

  it("bare drops the card surface, border and ring", () => {
    const out = html({ variant: "bare" });
    expect(out).not.toContain("bg-card");
    expect(out).not.toContain("border-border");
    expect(out).not.toContain("ring-2");
    expect(out).toContain("bg-transparent");
  });

  it("bare with a leading slot has no surface on the container", () => {
    const out = html({ variant: "bare", leading: createElement("span", null, "X") });
    expect(out).not.toContain("border-border");
    expect(out).not.toContain("ring-2");
  });

  it("lg is the larger home size", () => {
    const out = html({ size: "lg" });
    expect(out).toContain("h-12");
    expect(out).toContain("w-5");
  });
});
