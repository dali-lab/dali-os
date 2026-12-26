import { expect, it } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { Avatar, type AvatarSize } from "../Avatar";

const initials = (size: AvatarSize) => renderToStaticMarkup(<Avatar name="Mira Chen" size={size} />).split(/<[^>]+>/).join("");

it("shows one initial in the circles too small for two", () => {
  expect((["xs", "compact", "sm", "md", "lg"] as const).map(initials)).toEqual(["M", "M", "MC", "MC", "MC"]);
});

it("keeps an emoji whole in a small circle", () => {
  expect(renderToStaticMarkup(<Avatar name="🚀 Launch" size="xs" />)).toContain(">🚀<");
});
