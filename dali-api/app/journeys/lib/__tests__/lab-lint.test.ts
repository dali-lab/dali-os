import { describe, expect, it } from "vitest";
import { lintFile, lintFiles } from "../lab-lint";

const KNOWN: Record<string, RegExp> = { color: /^(red|blue|initial)$/, padding: /^(\d+px|initial)$/, "background-image": /^(url\(.*\)|initial)$/ };
const supports = (p: string, v: string) => KNOWN[p]?.test(v) ?? false;

const lint = (path: string, code: string, others: Record<string, string> = {}) =>
  lintFile({ ...others, [path]: code }, path, supports).map((p) => ({ at: code.slice(p.from, p.to), severity: p.severity, message: p.message }));
const messages = (path: string, code: string, others?: Record<string, string>) => lint(path, code, others).map((p) => p.message);

describe("JavaScript", () => {
  it("accepts scripts, modules and modern syntax", () => {
    expect(messages("a.js", "const f = async () => { await x?.y; };")).toEqual([]);
    expect(messages("a.js", 'import { b } from "./b.js";\nexport default b;', { "b.js": "" })).toEqual([]);
    expect(messages("a.js", "with (Math) { max(1, 2); }")).toEqual([]);
    expect(messages("a.js", 'import confetti from "canvas-confetti";')).toEqual([]);
  });
  it("points at a syntax error", () => {
    expect(lint("a.js", "let x = 1;\nlet y = = 2;")).toEqual([{ at: "=", severity: "error", message: "Unexpected token." }]);
  });
  it("points at the unfinished line, not the end of the file", () => {
    expect(lint("a.js", "const a = [1];\nvar\n\n// 1. Do this\n// 2. Do that\n")).toEqual([
      { at: "var", severity: "error", message: "This line isn't finished." },
    ]);
    expect(lint("a.js", "let x =\n/* later */")).toEqual([{ at: "=", severity: "error", message: "This line isn't finished." }]);
    expect(lint("a.js", 'import a from "https://x.y/a.js";\nvar\n// c').map((p) => p.at)).toEqual(["var"]);
  });
  it("points at the bracket that is never closed", () => {
    expect(lint("a.js", "function go() {\n  hi([1]);\n// end\n")).toEqual([{ at: "{", severity: "error", message: "This { is never closed." }]);
    expect(lint("a.js", "go(`${1}`, [2]\n")).toEqual([{ at: "(", severity: "error", message: "This ( is never closed." }]);
  });
  it("reports importing a file the lab doesn't have", () => {
    expect(lint("a.js", 'import b from "./b.js";')).toEqual([{ at: '"./b.js"', severity: "error", message: "./b.js isn't in this lab." }]);
  });
});

describe("CSS", () => {
  it("accepts valid rules, groups, custom properties and font faces", () => {
    const css = `@import url("x.css");
:root { --gap: 4px; }
/* a { note: } */
@media (min-width: 1px) { a:hover { color: red !important; padding: var(--gap) } }
@keyframes k { from { color: red; } to { color: blue; } }
@font-face { font-family: "X"; src: url(x.woff2) format("woff2"); }
.a { color: red; &:hover { color: blue; } @media print { color: red; } }
.b { background-image: url(data:image/png;base64,AAAA); -webkit-thing: 1; }`;
    expect(messages("a.css", css)).toEqual([]);
  });
  it("warns about misspelled properties and bad values", () => {
    expect(lint("a.css", "a { colr: red; color: rde; }")).toEqual([
      { at: "colr", severity: "warning", message: "colr isn't a CSS property." },
      { at: "rde", severity: "warning", message: '"rde" isn\'t a valid value for color.' },
    ]);
  });
  it("finds missing semicolons, values and colons", () => {
    expect(lint("a.css", "a {\n  color: red\n  padding: 1px;\n}")).toEqual([
      { at: "d", severity: "error", message: "Missing ; at the end of this line." },
    ]);
    expect(messages("a.css", "a { color: ; }")).toEqual(["color needs a value."]);
    expect(messages("a.css", "a { color red; }")).toEqual(["Expected a property and a value, like color: red."]);
  });
  it("finds unbalanced braces, comments and quotes", () => {
    expect(messages("a.css", "a { color: red;")).toEqual(["This { is never closed. Add a }."]);
    expect(messages("a.css", "a { color: red; } }")).toEqual(["This } has no matching {."]);
    expect(messages("a.css", "a { color: red; } /* hm")).toEqual(["This comment is never closed. Add */."]);
    expect(messages("a.css", '@import "x.css;')).toEqual(['Missing closing ".']);
    expect(messages("a.css", "{ color: red; }")).toEqual(["This { needs a selector before it."]);
    expect(messages("a.css", "a { color: red; }\n.b")).toEqual(["Expected a { after this selector."]);
  });
});

describe("HTML", () => {
  it("accepts a normal page", () => {
    const html = `<!doctype html>
<html><head><title>a < b</title><link rel="stylesheet" href="a.css"></head>
<body><!-- <b> --><ul><li>one<li>two</ul><p>x<br><img src="https://x.y/z.png" alt="">
<svg viewBox="0 0 1 1"><path d="M0 0"/></svg><a href="#top">t</a><a href="mailto:a@b.c">m</a>
<script src="a.js"></script><script>if (1 < 2) { "</b>"; }</script></body></html>`;
    expect(messages("index.html", html, { "a.css": "", "a.js": "" })).toEqual([]);
  });
  it("finds tags that are never closed or never opened", () => {
    expect(lint("index.html", "<div><b>hi</div>")).toEqual([{ at: "<b", severity: "error", message: "<b> is never closed. Add </b>." }]);
    expect(messages("index.html", "<section>")).toEqual(["<section> is never closed. Add </section>."]);
    expect(messages("index.html", "hi</div>")).toEqual(["</div> has no opening <div>."]);
    expect(messages("index.html", "<script>go()")).toEqual(["<script> is never closed. Add </script>."]);
    expect(messages("index.html", "<p>a</p><!-- x")).toEqual(["This comment is never closed. Add -->."]);
  });
  it("finds broken tags", () => {
    expect(messages("index.html", "<div <p>hi</p>")).toEqual(["<div is missing its closing >."]);
    expect(messages("index.html", '<a href="x>hi</a>')).toEqual(["<a> has a quote that is never closed."]);
  });
  it("warns about repeated ids and images with no alt", () => {
    expect(lint("index.html", '<i id="a"></i><i id="a"></i>')).toEqual([
      { at: 'id="a"', severity: "warning", message: 'The id "a" is already used on this page.' },
    ]);
    expect(messages("index.html", '<img src="https://x.y/z.png">')[0]).toMatch(/^Add an alt/);
  });
  it("reports links to files the lab doesn't have, from the page's own folder", () => {
    expect(lint("p/a.html", '<script src="../x.js"></script><a href="b.html">b</a>', { "p/b.html": "" })).toEqual([
      { at: 'src="../x.js"', severity: "error", message: "../x.js isn't in this lab." },
    ]);
    expect(messages("index.html", '<script src="x.js?v=1"></script>', { "x.js": "" })).toEqual([]);
  });
  it("checks code inside style and script tags at the right place", () => {
    expect(lint("index.html", "<style>a { colr: red; }</style><script>let = = 1</script>").map((p) => p.at)).toEqual(["colr", "="]);
    expect(messages("index.html", '<script type="application/json">{"a":</script>')).toEqual([]);
  });
});

describe("other files", () => {
  it("checks JSON and skips file types it doesn't know", () => {
    expect(messages("a.json", '{"a": 1}')).toEqual([]);
    expect(messages("a.json", '{"a": 1,}')[0]).toMatch(/valid JSON/);
    expect(messages("notes.txt", "<b>{{")).toEqual([]);
  });
  it("lints every file by path", () => {
    expect(Object.keys(lintFiles({ "a.css": "", "b.js": "(" }, supports))).toEqual(["a.css", "b.js"]);
  });
});
