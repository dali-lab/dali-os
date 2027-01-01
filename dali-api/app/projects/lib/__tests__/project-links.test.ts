import { describe, expect, it } from "vitest";
import { normalizeLinkUrl, ownUrls } from "../project-links";

describe("normalizeLinkUrl", () => {
  it.each([
    ["https://a.org/x?y=1", "https://a.org/x?y=1"],
    ["  a.org/x ", "https://a.org/x"],
    ["a.org:8080/x", "https://a.org:8080/x"],
    ["http://a.org", "http://a.org/"],
  ])("keeps %s as %s", (raw, url) => expect(normalizeLinkUrl(raw)).toBe(url));

  it.each(["", "  ", "javascript:alert(1)", "javascript://a.org/%0aalert(1)", "data:text/html,x", "ftp://a.org", "mailto:a@b.org", "https://me:pw@a.org", "localhost", "two words.org"])(
    "turns down %j",
    (raw) => expect(normalizeLinkUrl(raw)).toBeNull(),
  );
});

it("ownUrls lists the site, Figma files and repositories", () => {
  expect(ownUrls({ deploymentUrl: "s", figmaUrls: ["f"], repoUrls: ["r"] })).toEqual(["s", "f", "r"]);
  expect(ownUrls({ deploymentUrl: null, figmaUrls: [], repoUrls: [] })).toEqual([]);
});
