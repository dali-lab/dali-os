import { readFileSync } from "node:fs";
import { join } from "node:path";
import { expect, it } from "vitest";
import { DOC_TITLE_CLASS } from "../page-card";

const css = readFileSync(join(__dirname, "..", "theme.css"), "utf8");
const appCss = readFileSync(join(__dirname, "..", "..", "..", "app.css"), "utf8");
const number = (source: string, pattern: RegExp) => {
  const match = source.match(pattern);
  expect(match, String(pattern)).not.toBeNull();
  return Number(match![1]);
};

const headings = [
  /\.doc-canvas \[data-prev-level="1"\] \{\s*--level: ([\d.]+)em/,
  /\.doc-canvas \[data-prev-level="2"\] \{\s*--level: ([\d.]+)em/,
  /\.doc-canvas \[data-prev-level="3"\] \{\s*--level: ([\d.]+)em/,
];

it("steps headings down from level 1 and keeps them above body text", () => {
  const [one, two, three] = headings.map((pattern) => number(css, pattern));
  expect(one).toBeGreaterThan(two);
  expect(two).toBeGreaterThan(three);
  expect(three).toBeGreaterThan(1);
});

it("keeps the document title larger than Heading 1, in small text too", () => {
  const headingOne = number(css, headings[0]);
  expect(DOC_TITLE_CLASS.split(" ")).toContain("text-3xl");
  const title = number(appCss, /--text-3xl: (\d+)px/);
  const body = number(css, /html:root \.dali-doc \.bn-editor \{\s*font-size: (\d+)px/);
  const smallTitle = number(css, /html:root \.doc-canvas--small \.doc-title \{\s*font-size: (\d+)px/);
  const smallBody = number(css, /html:root \.doc-canvas--small \.dali-doc \.bn-editor \{\s*font-size: (\d+)px/);
  expect(title).toBeGreaterThan(headingOne * body);
  expect(smallTitle).toBeGreaterThan(headingOne * smallBody);
});
