import { describe, expect, it } from "vitest";
import { useOsChrome } from "~/components/os-chrome";

describe("useOsChrome", () => {
  it("has no os flag, since there is only one look", () => {
    expect(useOsChrome()).not.toHaveProperty("os");
  });

  it("sets the page title at the 24px step", () => {
    expect(useOsChrome().pageTitle.split(" ")).toEqual(expect.arrayContaining(["text-2xl", "font-bold"]));
  });

  it("sets section titles at the 15px step", () => {
    expect(useOsChrome().sectionTitle.split(" ")).toContain("text-base");
  });
});
