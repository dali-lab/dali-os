import { describe, expect, it } from "vitest";
import { previewLines } from "../card-preview";

const block = (type: string, text: string, over: Record<string, unknown> = {}) => ({ type, props: {}, content: [{ type: "text", text, styles: {} }], children: [], ...over });

describe("previewLines", () => {
  it("keeps headings, lists, checks and quotes apart", () => {
    expect(
      previewLines([
        block("heading", "Goals"),
        block("paragraph", "Ship   it"),
        block("bulletListItem", "Map"),
        block("checkListItem", "Book", { props: { checked: true } }),
        block("quote", "Soon"),
      ]),
    ).toEqual([
      { kind: "heading", text: "Goals" },
      { kind: "text", text: "Ship it" },
      { kind: "bullet", text: "Map" },
      { kind: "check", text: "Book", checked: true },
      { kind: "quote", text: "Soon" },
    ]);
  });

  it("numbers each list from one and indents what is nested, two levels at most", () => {
    const deep = block("bulletListItem", "a", { children: [block("bulletListItem", "b", { children: [block("bulletListItem", "c", { children: [block("bulletListItem", "d")] })] })] });
    expect(previewLines([deep]).map((l) => l.depth ?? 0)).toEqual([0, 1, 2, 2]);
    const lines = previewLines([block("numberedListItem", "x"), block("numberedListItem", "y"), block("paragraph", "-"), block("numberedListItem", "z")]);
    expect(lines.map((l) => l.number)).toEqual([1, 2, undefined, 1]);
  });

  it("leaves out collapsed sections, media and suggestions nobody has kept, like the Slack preview", () => {
    expect(
      previewLines([
        block("heading", "Transcript", { props: { isToggleable: true }, children: [block("paragraph", "said aloud")] }),
        { type: "image", props: { url: "https://x.test/a.png" }, children: [] },
        block("paragraph", "Mine"),
      ]),
    ).toEqual([{ kind: "text", text: "Mine" }]);
  });

  it("ends long text on a whole word with an ellipsis", () => {
    const [line] = previewLines([block("paragraph", `${"word ".repeat(39)}before the launch`)]);
    expect(line.text).toBe(`${"word ".repeat(39).trim()}…`);
  });

  it("leaves out an opening heading that repeats the title, and only that one", () => {
    const heading = block("heading", "Map  Handoff");
    expect(previewLines([heading, block("paragraph", "Contacts"), heading], "map handoff").map((l) => l.text)).toEqual(["Contacts", "Map Handoff"]);
    expect(previewLines([heading], "Other")).toHaveLength(1);
    expect(previewLines([block("paragraph", "Map Handoff")], "Map Handoff")).toHaveLength(1);
  });

  it("caps how much it returns, and is empty for a blank document", () => {
    const nested = block("bulletListItem", "x".repeat(500), { children: Array.from({ length: 40 }, () => block("bulletListItem", "y")) });
    expect(previewLines([nested])).toHaveLength(14);
    expect(previewLines([nested])[0].text).toHaveLength(200);
    expect(previewLines([block("paragraph", " ")])).toEqual([]);
  });
});
