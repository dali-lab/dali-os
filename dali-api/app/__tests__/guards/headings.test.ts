import { describe, expect, it } from "vitest";
import { APP_CSS } from "./lib/contrast";
import { appFilesWithText } from "./lib/source";

// Slides are another surface, and a device code is read out letter by letter.
const OWN_LOOK = /^(components\/slides\/(deck|pptx)|email\/lib|routes\/link\.tsx)/;
const CAPITALS = /["'`\s](?:[\w-]+:)*uppercase["'`\s]|textTransform/;

describe("headings and labels", () => {
  it("are sentence case: nothing turns text into capitals", () => {
    expect(appFilesWithText(/\.tsx?$/, OWN_LOOK).filter(({ src }) => CAPITALS.test(src)).map(({ f }) => f)).toEqual([]);
    expect(APP_CSS).not.toMatch(/text-transform: uppercase/);
  });

  it.each(['"text-xs uppercase"', '"sm:uppercase"', '{ textTransform: "uppercase" }'])("is caught as %s", (source) => expect(source).toMatch(CAPITALS));
});
