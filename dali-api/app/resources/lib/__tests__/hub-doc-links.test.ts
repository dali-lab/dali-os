import { describe, expect, it } from "vitest";
import { docIdFromHref, extractHubDocIds, hubDocPath, isBlankDoc, rewriteHubDocLinks } from "../hub-doc-links";

const text = (t: string) => ({ type: "text", text: t, styles: {} });
const link = (href: string) => ({ type: "link", href, content: [text("x")] });
const para = (content: unknown[], children: unknown[] = []) => ({ type: "paragraph", content, children });

describe("docIdFromHref", () => {
  it.each([
    ["/documents/a1", "a1"],
    ["/documents/a1/", "a1"],
    ["https://os.example.edu/documents/a1", "a1"],
    ["http://other.test/documents/a1?x=1#h", "a1"],
    ["/documents/a1#section", "a1"],
  ])("reads %s", (href, id) => expect(docIdFromHref(href)).toBe(id));

  it.each(["/documents/a1/export", "/drive", "/drive/folder/a1", "https://example.com/page", "mailto:a@b.c", "/documents", "", "javascript:alert(1)"])(
    "ignores %s",
    (href) => expect(docIdFromHref(href)).toBeNull(),
  );

  it("ignores non-strings", () => expect(docIdFromHref(undefined)).toBeNull());
});

describe("extractHubDocIds", () => {
  it("collects inline links, absolute links and page mentions in reading order", () => {
    const blocks = [
      para([link("/documents/a"), text(" and "), link("https://os.example.edu/documents/b?x=1")]),
      para([{ type: "pageMention", props: { pageId: "c", label: "C" } }]),
    ];
    expect(extractHubDocIds(blocks)).toEqual(["a", "b", "c"]);
  });

  it("walks nested children before later siblings", () => {
    const blocks = [para([link("/documents/a")], [para([link("/documents/b")], [para([link("/documents/c")])])]), para([link("/documents/d")])];
    expect(extractHubDocIds(blocks)).toEqual(["a", "b", "c", "d"]);
  });

  it("reads table cells", () => {
    const table = {
      type: "table",
      content: { type: "tableContent", rows: [{ cells: [[link("/documents/a")], { type: "tableCell", content: [link("/documents/b")] }] }] },
      children: [],
    };
    expect(extractHubDocIds([table])).toEqual(["a", "b"]);
  });

  it("dedupes keeping the first position", () => {
    expect(extractHubDocIds([para([link("/documents/a"), link("/documents/b"), link("/documents/a")])])).toEqual(["a", "b"]);
  });

  it("ignores outside links, drive links, sub-paths and other mentions", () => {
    const blocks = [
      para([link("https://example.com/x"), link("/drive"), link("/documents/a/export"), { type: "mention", props: { id: "u1", label: "ada" } }, text("plain")]),
    ];
    expect(extractHubDocIds(blocks)).toEqual([]);
  });

  it("returns nothing for empty or malformed content", () => {
    expect(extractHubDocIds(null)).toEqual([]);
    expect(extractHubDocIds({})).toEqual([]);
    expect(extractHubDocIds([null, "x", { type: "paragraph" }])).toEqual([]);
  });
});

describe("rewriteHubDocLinks", () => {
  const ids = new Set(["a", "b"]);

  it("points links to hub docs at the in-hub url, including nested ones", () => {
    const out = rewriteHubDocLinks(
      [para([link("/documents/a"), link("https://os.example.edu/documents/b")], [para([link("/documents/a")])])],
      "h1",
      ids,
    ) as any[];
    expect(out[0].content[0].href).toBe(hubDocPath("h1", "a"));
    expect(out[0].content[1].href).toBe("/resources/h1/docs/b");
    expect(out[0].children[0].content[0].href).toBe("/resources/h1/docs/a");
  });

  it("leaves other links alone", () => {
    const out = rewriteHubDocLinks([para([link("/documents/z"), link("/drive"), link("https://example.com")])], "h1", ids) as any[];
    expect(out[0].content.map((n: any) => n.href)).toEqual(["/documents/z", "/drive", "https://example.com"]);
  });

  it("does not mutate its input", () => {
    const input = [para([link("/documents/a")])];
    const before = JSON.stringify(input);
    rewriteHubDocLinks(input, "h1", ids);
    expect(JSON.stringify(input)).toBe(before);
  });

  it("rewrites table cell links", () => {
    const table = { type: "table", content: { type: "tableContent", rows: [{ cells: [[link("/documents/a")]] }] }, children: [] };
    const out = rewriteHubDocLinks([table], "h1", ids) as any[];
    expect(out[0].content.rows[0].cells[0][0].href).toBe("/resources/h1/docs/a");
  });
});

describe("isBlankDoc", () => {
  it("is blank for no blocks, empty paragraphs and whitespace", () => {
    expect(isBlankDoc([])).toBe(true);
    expect(isBlankDoc([para([]), para([text("  ")])])).toBe(true);
  });

  it("is not blank with text, nested text or another block type", () => {
    expect(isBlankDoc([para([text("hi")])])).toBe(false);
    expect(isBlankDoc([para([], [para([text("hi")])])])).toBe(false);
    expect(isBlankDoc([{ type: "image", props: {} }])).toBe(false);
  });
});

const component = (data: unknown) => ({ type: "component", props: { kind: "links", data: JSON.stringify(data) }, children: [] });

describe("component block links", () => {
  const card = component({
    fields: { title: "Start here", href: "https://os.example.edu/documents/f" },
    items: [
      { title: "Roles", href: "https://os.example.edu/documents/a" },
      { title: "Pay", href: "os.example.edu/documents/b" },
      { title: "Drive", href: "https://os.example.edu/drive" },
      { title: "No link" },
    ],
  });

  it("collects doc links from a component's fields and items", () => {
    expect(extractHubDocIds([card])).toEqual(["f", "a", "b"]);
  });

  it("rewrites component links to hub docs and leaves the rest", () => {
    const [out] = rewriteHubDocLinks([card], "h1", new Set(["a", "b"])) as { props: { data: string } }[];
    const data = JSON.parse(out.props.data);
    expect(data.fields.href).toBe("https://os.example.edu/documents/f");
    expect(data.items.map((i: { href?: string }) => i.href)).toEqual([
      hubDocPath("h1", "a"),
      hubDocPath("h1", "b"),
      "https://os.example.edu/drive",
      undefined,
    ]);
  });

  it("does not change the stored component data", () => {
    const before = JSON.stringify(card);
    rewriteHubDocLinks([card], "h1", new Set(["a"]));
    expect(JSON.stringify(card)).toBe(before);
  });

  it("skips component data that isn't JSON", () => {
    const broken = { type: "component", props: { kind: "links", data: "{oops" } };
    expect(extractHubDocIds([broken])).toEqual([]);
    expect(rewriteHubDocLinks([broken], "h1", new Set(["a"]))).toEqual([broken]);
  });
});
