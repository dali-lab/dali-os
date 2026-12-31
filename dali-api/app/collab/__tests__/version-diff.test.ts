import { describe, expect, it } from "vitest";
import { MARK, diffBlocks, diffInline, type DiffRow } from "../version-diff";
import type { DocBlock, DocInline } from "../blocknote-server";

const text = (value: string, styles: Record<string, unknown> = {}): DocInline => ({ type: "text", text: value, styles });
const block = (id: string, content: DocBlock["content"], over: Partial<DocBlock> = {}): DocBlock => ({
  id,
  type: "paragraph",
  props: {},
  content: typeof content === "string" ? [text(content)] : content,
  children: [],
  ...over,
});
const plain = (content: DocInline[]): string =>
  content
    .map((c) => (c.type === "link" ? `<${c.href}>${plain(c.content!)}` : (c.text ?? `@${String(c.props?.label)}`)))
    .join("")
    .replaceAll(MARK.insert, "[+")
    .replaceAll(MARK.insertEnd, "]")
    .replaceAll(MARK.remove, "[-")
    .replaceAll(MARK.removeEnd, "]");
const words = (a: string, b: string) => plain(diffInline([text(a)], [text(b)]));
const show = (rows: DiffRow[]) =>
  rows.map((r) => `${r.kind}${r.formatting ? "*" : ""} ${Array.isArray(r.block.content) ? plain(r.block.content) : r.block.type}`);

describe("diffInline", () => {
  it("marks the words that changed and leaves the rest", () => {
    expect(words("Send slides by Thursday so we can test", "Send slides by Wednesday so we can test")).toBe(
      "Send slides by [-Thursday][+Wednesday] so we can test",
    );
  });

  it("joins neighbouring changes into one removal and one addition", () => {
    expect(words("then we leave some time for questions at the end", "then we leave two minutes of questions at the end")).toBe(
      "then we leave [-some time for][+two minutes of] questions at the end",
    );
  });

  it("shows a rewritten block as all removed, then all added", () => {
    expect(words("interviews behind, rooms", "Hiring starts a week late because of the holiday")).toBe(
      "[-interviews behind, rooms][+Hiring starts a week late because of the holiday]",
    );
  });

  it("compares text without spaces between words a character at a time", () => {
    expect(words("会議は月曜日です", "会議は火曜日です")).toBe("会議は[-月][+火]曜日です");
  });

  it("keeps styles, and marks a changed link and mention", () => {
    const link = (href: string): DocInline => ({ type: "link", href, content: [text("the plan")] });
    const mention = (label: string): DocInline => ({ type: "mention", props: { id: label, label } });
    const out = diffInline(
      [text("Please ask "), mention("Ada"), text(" about "), link("https://a"), text(" before Friday", { bold: true })],
      [text("Please ask "), mention("Ben"), text(" about "), link("https://b"), text(" before Friday", { bold: true })],
    );
    expect(plain(out)).toBe("Please ask [-@Ada][+@Ben] about <https://a>[-the plan]<https://b>[+the plan] before Friday");
    expect(out.at(-1)).toEqual(text(" before Friday", { bold: true }));
  });

  it("ignores marker characters typed into the document", () => {
    expect(words(`a${MARK.insert}b`, "ab")).toBe("ab");
  });

  it("still answers for a very long block", () => {
    const long = (word: string) => Array.from({ length: 3000 }, (_, i) => `${word}${i}`).join(" ");
    expect(words(long("a"), long("b"))).toBe(`[-${long("a")}][+${long("b")}]`);
  });
});

describe("diffBlocks", () => {
  it("reports changed, added and removed blocks in reading order", () => {
    const before = [block("a", "Title"), block("b", "Each team gets four minutes"), block("c", "To be decided")];
    const after = [block("a", "Title"), block("b", "Each team gets five minutes"), block("d", "Use the recorded backup")];
    expect(show(diffBlocks(before, after))).toEqual([
      "same Title",
      "changed Each team gets [-four][+five] minutes",
      "added Use the recorded backup",
      "removed To be decided",
    ]);
  });

  it("matches blocks by their words when an AI edit gave them new ids", () => {
    const before = [block("a", "Doors open at six"), block("b", "Bring your laptop and charger")];
    const after = [block("x", "Doors open at six"), block("y", "Bring your laptop and a charger")];
    expect(show(diffBlocks(before, after))).toEqual(["same Doors open at six", "changed Bring your laptop and [+a ]charger"]);
  });

  it("marks only the block that moved", () => {
    const [a, b, c] = [block("a", "One"), block("b", "Two"), block("c", "Three")];
    expect(show(diffBlocks([a, b, c], [c, a, b]))).toEqual(["moved Three", "same One", "same Two"]);
  });

  it("flags a change of look without marking any words", () => {
    const before = [block("a", "Plan"), block("b", "Ship it", { type: "checkListItem", props: { checked: false } }), block("c", "Bold me")];
    const after = [
      block("a", "Plan", { type: "heading", props: { level: 2 } }),
      block("b", "Ship it", { type: "checkListItem", props: { checked: true } }),
      block("c", [text("Bold me", { bold: true })]),
    ];
    expect(show(diffBlocks(before, after))).toEqual(["changed* Plan", "changed* Ship it", "changed* Bold me"]);
  });

  it("leaves out blank lines", () => {
    expect(show(diffBlocks([block("a", "One")], [block("a", "One"), block("b", []), block("c", " ")]))).toEqual(["same One"]);
  });

  it("shows a replaced image as the old one removed and the new one added", () => {
    const image = (url: string) => block("i", undefined, { type: "image", props: { url } });
    expect(show(diffBlocks([image("a.png")], [image("b.png")]))).toEqual(["removed image", "added image"]);
  });

  it("marks words inside table cells, and replaces a table whose shape changed", () => {
    const table = (...rows: string[][]) =>
      block("t", { type: "tableContent", rows: rows.map((cells) => ({ cells: cells.map((c) => [text(c)]) })) }, { type: "table" });
    const [row] = diffBlocks([table(["Owner", "due on Friday"])], [table(["Owner", "due on Monday"])]);
    expect(row!.kind).toBe("changed");
    expect(JSON.stringify(row!.block.content)).toContain(`${MARK.remove}Friday${MARK.removeEnd}`);
    expect(show(diffBlocks([table(["Owner"])], [table(["Owner"], ["Ada"])]))).toEqual(["removed table", "added table"]);
  });

  it("walks nested blocks and columns, and keeps list numbers", () => {
    const item = (id: string, value: string, children: DocBlock[] = []) => block(id, value, { type: "numberedListItem", children });
    const doc = [
      item("a", "First", [block("n", "Nested")]),
      item("b", "Second"),
      block("cols", undefined, { type: "columnList", children: [block("col", undefined, { type: "column", children: [block("in", "Inside")] })] }),
    ];
    const rows = diffBlocks(doc, doc);
    expect(rows.map((r) => [r.depth, r.block.type, r.block.props.start])).toEqual([
      [0, "numberedListItem", 1],
      [1, "paragraph", undefined],
      [0, "numberedListItem", 2],
      [0, "paragraph", undefined],
    ]);
  });
});
