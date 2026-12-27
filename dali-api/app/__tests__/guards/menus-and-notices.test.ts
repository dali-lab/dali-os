import { describe, expect, it } from "vitest";
import { APP_CSS } from "./lib/contrast";
import { appFilesWithText } from "./lib/source";

/** Authored content, the games, the brand pages, and the strip that has to be loud. */
const OWN_LOOK =
  /^(generated\/|email\/|components\/(slides|auth|alumni-|ImpersonationBanner|ui\/Notice)|booking\/(components\/guest|routes\/book))/;
/** The filter picker swaps its rows for a second step in place. */
const HAND_MADE_MENUS = ["components/FilterBar.tsx"];
const FILES = appFilesWithText(/\.tsx$/, OWN_LOOK);

describe("dialogs", () => {
  it("keep their header and footer in view", () => {
    expect(APP_CSS).toMatch(/\.os-modal-header,\s*\.os-modal-footer \{\s*position: sticky/);
  });
});

describe("floating layers", () => {
  it("wear one surface", () => {
    expect(APP_CSS).not.toContain("cal-surface");
    expect(FILES.filter(({ src }) => src.includes("cal-surface")).map(({ f }) => f)).toEqual([]);
  });

  it("have no hand-made menu", () => {
    expect(FILES.filter(({ f, src }) => /role="menuitem/.test(src) && !f.startsWith("components/ui/") && !HAND_MADE_MENUS.includes(f)).map(({ f }) => f)).toEqual([]);
  });
});
