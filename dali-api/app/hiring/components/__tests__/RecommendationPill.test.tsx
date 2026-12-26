import { renderToStaticMarkup } from "react-dom/server";
import { expect, it } from "vitest";
import { RecommendationPill } from "~/hiring/components/RecommendationPill";
import { RECOMMENDATIONS } from "~/hiring/lib/labels";

it("tells hire from no hire in words and color", () => {
  const tones = RECOMMENDATIONS.map((value) => {
    const html = renderToStaticMarkup(<RecommendationPill value={value} />);
    expect(html.toLowerCase()).toContain(value.toLowerCase());
    return html.match(/os-tone--(\w+)/)?.[1];
  });
  expect(tones).toEqual(["good", "good", "warning", "warning", "danger"]);
});

it("still shows a value it doesn't know", () => {
  expect(renderToStaticMarkup(<RecommendationPill value="Maybe" />)).toContain("Maybe");
});
