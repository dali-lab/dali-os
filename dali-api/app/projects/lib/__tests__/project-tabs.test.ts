import { describe, expect, it } from "vitest";
import { boardLinkOnProgress, parseProjectTab } from "../project-tabs";

describe("parseProjectTab", () => {
  it.each([
    [null, "overview"],
    ["nonsense", "overview"],
    ["overview", "overview"],
    ["details", "overview"],
    ["progress", "progress"],
    ["board", "progress"],
    ["drive", "drive"],
    ["mentorship", "mentorship"],
  ])("reads ?tab=%s as %s", (value, tab) => {
    expect(parseProjectTab(value)).toBe(tab);
  });
});

describe("boardLinkOnProgress", () => {
  const on = (search: string) => boardLinkOnProgress(new URL(`https://os.test/projects/p1${search}`));

  it.each(["side=task%3At1", "side=story%3As1", "side=epic%3Ae1", "task=t1", "view=list", "sprint=all", "epic=e1", "story=s1", "new=1"])(
    "opens a link with ?%s on Progress",
    (query) => {
      expect(on(`?${query}`)).toBe(`/projects/p1?${query}&tab=progress`);
    },
  );

  it("leaves a link that already names a tab", () => {
    expect(on("?tab=progress&side=task:t1")).toBeNull();
    expect(on("?tab=overview&view=list")).toBeNull();
  });

  it("leaves the bare page, and a document open beside it, on Overview", () => {
    expect(on("")).toBeNull();
    expect(on("?side=doc:d1")).toBeNull();
  });
});
