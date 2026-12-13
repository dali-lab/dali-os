import { describe, expect, it } from "vitest";
import { useOsChrome } from "~/components/os-chrome";

describe("useOsChrome", () => {
  it("has no os flag, since there is only one look", () => {
    expect(useOsChrome()).not.toHaveProperty("os");
  });

  it("sets the page title in the body face, so an h1 does not pick up the heading font", () => {
    expect(useOsChrome().pageTitle.split(" ")).toContain("font-os");
  });

  it("keeps section titles in the heading face", () => {
    expect(useOsChrome().sectionTitle.split(" ")).toContain("font-heading");
  });
});
