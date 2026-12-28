import { expect, it } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { DottedName } from "../DottedName";

it("offers a line break after each dot and changes no characters", () => {
  const html = renderToStaticMarkup(<DottedName name="education.session.update" />);
  expect(html).toBe("education.<wbr/>session.<wbr/>update");
});

it("leaves a name with no dots alone", () => {
  expect(renderToStaticMarkup(<DottedName name="login" />)).toBe("login");
});
