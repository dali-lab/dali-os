// @vitest-environment jsdom
import { BlockNoteEditor } from "@blocknote/core";
import { describe, expect, it } from "vitest";
import { EDITOR_PRESETS } from "../../features";
import { buildSchema } from "../build";

function editor(preset: "resource" | "document" = "resource"): BlockNoteEditor {
  return BlockNoteEditor.create({ schema: buildSchema(EDITOR_PRESETS[preset]) } as never);
}

type Parsed = { type: string; props: Record<string, unknown>; content: unknown; children: Parsed[] };

async function roundTrip(block: unknown, preset: "resource" | "document" = "resource"): Promise<Parsed[]> {
  const ed = editor(preset);
  ed.replaceBlocks(ed.document, [block as never]);
  const html = await ed.blocksToHTMLLossy([ed.document[0]] as never);
  return (await ed.tryParseHTMLToBlocks(html)) as unknown as Parsed[];
}

async function parse(html: string): Promise<Parsed[]> {
  return (await editor().tryParseHTMLToBlocks(html)) as unknown as Parsed[];
}

const text = (s: string, styles = {}) => ({ type: "text", text: s, styles });

describe("custom blocks survive a trip through external HTML", () => {
  it("keeps a callout's icon and formatted text", async () => {
    const [callout, ...rest] = await roundTrip({
      type: "callout",
      props: { emoji: "🚨" },
      content: [text("Read ", { bold: true }), { type: "mention", props: { id: "u1", label: "ada" } }],
    });
    expect(rest).toEqual([]);
    expect(callout).toMatchObject({
      type: "callout",
      props: { emoji: "🚨" },
      content: [text("Read ", { bold: true }), { type: "mention", props: { id: "u1", label: "ada" } }],
    });
  });

  it("keeps the default callout icon", async () => {
    const [callout] = await roundTrip({ type: "callout", content: "Note" });
    expect(callout).toMatchObject({ type: "callout", props: { emoji: "💡" }, content: [text("Note")] });
  });

  it("keeps the text of a callout's nested paragraphs", async () => {
    const blocks = await roundTrip({
      type: "callout",
      content: "First",
      children: [{ type: "paragraph", content: "Second" }],
    });
    expect(blocks).toMatchObject([
      { type: "callout", content: [text("First")] },
      { type: "paragraph", content: [text("Second")] },
    ]);
  });

  it("keeps a bookmark's link and caption", async () => {
    expect(await roundTrip({ type: "embed", props: { url: "https://example.com/a", title: "Example" } })).toMatchObject([
      { type: "embed", props: { url: "https://example.com/a", title: "Example" } },
    ]);
  });

  it("keeps an empty bookmark as a bookmark", async () => {
    expect(await roundTrip({ type: "embed" })).toMatchObject([{ type: "embed", props: { url: "", title: "" } }]);
  });

  it("keeps a task's ids and title", async () => {
    expect(await roundTrip({ type: "task", props: { taskId: "t1", label: "Ship it", projectId: "p1" } }, "document")).toMatchObject([
      { type: "task", props: { taskId: "t1", label: "Ship it", projectId: "p1" } },
    ]);
  });

  it("keeps a component's kind and data", async () => {
    const data = JSON.stringify({ items: [{ title: "Deadline" }] });
    expect(await roundTrip({ type: "component", props: { kind: "timeline", data } })).toEqual([
      expect.objectContaining({ type: "component", props: { kind: "timeline", data }, children: [] }),
    ]);
  });
});

describe("callouts from exported HTML", () => {
  it("reads an exported callout", async () => {
    expect(await parse('<div data-callout=""><span>✅</span><div>Done <strong>now</strong></div></div>')).toMatchObject([
      { type: "callout", props: { emoji: "✅" }, content: [text("Done "), text("now", { bold: true })] },
    ]);
  });
});

describe("ordinary HTML is left alone", () => {
  it("keeps a plain link as a link", async () => {
    expect(await parse('<p><a href="https://example.com">Example</a></p>')).toMatchObject([
      { type: "paragraph", content: [{ type: "link", href: "https://example.com" }] },
    ]);
  });

  it("keeps a link with a bookmark's class as a link", async () => {
    expect(await parse('<p><a class="dali-embed" href="https://example.com">Example</a></p>')).toMatchObject([
      { type: "paragraph", content: [{ type: "link", href: "https://example.com" }] },
    ]);
  });

  it("keeps a plain div as a paragraph", async () => {
    expect(await parse("<div>Hello</div>")).toMatchObject([{ type: "paragraph", content: [text("Hello")] }]);
  });

  it("keeps a task mention inline", async () => {
    const [paragraph] = await roundTrip({
      type: "paragraph",
      content: [text("See "), { type: "taskMention", props: { taskId: "t1", projectId: "p1", label: "Ship" } }],
    }, "document");
    expect(paragraph).toMatchObject({ type: "paragraph", content: [text("See "), { type: "taskMention", props: { taskId: "t1" } }] });
  });
});
