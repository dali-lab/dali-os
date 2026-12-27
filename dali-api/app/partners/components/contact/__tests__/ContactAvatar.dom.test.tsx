// @vitest-environment jsdom
import { expect, it } from "vitest";
import { renderDom } from "~/test-utils/render";
import { ContactAvatar } from "../ContactAvatar";

it.each([
  ["ada", null, "A"],
  ["🚀 Launch", null, "🚀"],
  [null, "grace@example.com", "G"],
  [null, null, "?"],
])("shows the first letter of %s / %s, with an emoji kept whole", (name, email, letter) => {
  expect(renderDom(<ContactAvatar contact={{ name, email }} />).container.textContent).toBe(letter);
});
