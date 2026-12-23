import { describe, expect, it } from "vitest";
import { linkTargetPath, parseLinkTarget } from "../link-target";

const ORIGIN = "https://os.example.edu";
const parse = (path: string) => parseLinkTarget(`${ORIGIN}${path}`, ORIGIN);
const AT = "2026-12-22T17:00:00.000Z";

describe("parseLinkTarget", () => {
  it.each([
    ["/documents/d1", { kind: "document", id: "d1" }],
    ["/documents/d1/public", { kind: "document", id: "d1" }],
    ["/whiteboard/w1", { kind: "whiteboard", id: "w1" }],
    ["/slides/s1", { kind: "slides", id: "s1" }],
    ["/slides/s1/present", { kind: "slides", id: "s1" }],
    ["/documents/file/f1", { kind: "file", id: "f1" }],
    ["/projects/p1", { kind: "project", id: "p1" }],
    ["/projects/p1?tab=meetings", { kind: "project", id: "p1" }],
    ["/projects/p1?tab=board&task=t1", { kind: "task", id: "t1", projectId: "p1" }],
    ["/calendar/meeting/m1", { kind: "meeting", id: "m1", occurrence: null }],
    [`/calendar/meeting/m1?occurrence=${encodeURIComponent(AT)}`, { kind: "meeting", id: "m1", occurrence: new Date(AT) }],
  ])("reads %s", (path, target) => expect(parse(path)).toEqual(target));

  it("reads a URL Slack has escaped", () => {
    expect(parse("/projects/p1?tab=progress&amp;task=t1")).toEqual({ kind: "task", id: "t1", projectId: "p1" });
  });

  it.each([
    "/hiring/applications/a1",
    "/expenses/e1",
    "/documents",
    "/documents/d1/preview.png",
    "/projects/p1/settings",
    "/book/ada/intro",
    "/",
  ])("ignores %s", (path) => expect(parse(path)).toBeNull());

  it("ignores other hosts, lookalikes and text that isn't a URL", () => {
    expect(parseLinkTarget("https://os.example.edu.evil.test/documents/d1", ORIGIN)).toBeNull();
    expect(parseLinkTarget("http://os.example.edu/documents/d1", ORIGIN)).toBeNull();
    expect(parseLinkTarget("not a url", ORIGIN)).toBeNull();
  });
});

describe("linkTargetPath", () => {
  it.each(["/documents/d1", "/documents/file/f1", "/whiteboard/w1", "/slides/s1", "/projects/p1", "/projects/p1?tab=progress&task=t1", "/calendar/meeting/m1",
    `/calendar/meeting/m1?occurrence=${encodeURIComponent(AT)}`,
  ])("round-trips %s", (path) => expect(linkTargetPath(parse(path)!)).toBe(path));
});
