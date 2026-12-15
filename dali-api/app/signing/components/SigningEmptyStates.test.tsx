import { describe, expect, it } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { NoVersions, NotInForce } from "./SigningEmptyStates";

describe("signing empty states", () => {
  it("draws the page seal for a document with no versions", () => {
    const html = renderToStaticMarkup(<NoVersions />);
    expect(html).toContain('data-empty-state-art="page-seal"');
    expect(html).toContain("No versions yet");
  });

  it("draws the page seal for a document not in force", () => {
    const html = renderToStaticMarkup(<NotInForce />);
    expect(html).toContain('data-empty-state-art="page-seal"');
    expect(html).toContain("Not in force anywhere yet");
  });
});
