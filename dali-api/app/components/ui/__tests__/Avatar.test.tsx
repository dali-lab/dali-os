import { expect, it } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { Avatar, type AvatarSize } from "../Avatar";

const initials = (size: AvatarSize) => renderToStaticMarkup(<Avatar name="Mira Chen" size={size} />).replace(/<[^>]+>/g, "");

it("shows one initial in the circles too small for two", () => {
  expect((["xs", "compact", "sm", "md", "lg"] as const).map(initials)).toEqual(["M", "M", "MC", "MC", "MC"]);
});
