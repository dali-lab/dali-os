// @vitest-environment jsdom
import { BlockNoteEditor } from "@blocknote/core";
import { en } from "@blocknote/core/locales";
import { locales as multiColumnLocales } from "@blocknote/xl-multi-column";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  BLOCKS_ATTR,
  blocksFromClipboardHtml,
  blocksToClipboardHtml,
  copyBlocksToClipboard,
  fitBlocksToSchema,
} from "./block-clipboard";
import { EDITOR_PRESETS, type Features } from "./features";
import { docPasteHandler } from "./paste-embed";
import { buildSchema, type DocEditorInstance } from "./schema/build";

const text = (value: string) => ({ type: "text", text: value, styles: {} });
const callout = {
  id: "c1",
  type: "callout",
  props: { emoji: "💡", backgroundColor: "default", textColor: "default", textAlignment: "left" },
  content: [text("Our mission")],
  children: [{ id: "c2", type: "paragraph", props: {}, content: [text("To elevate")], children: [] }],
};

function editorWith(content: unknown[], features: Features, mount = true) {
  const editor = BlockNoteEditor.create({
    schema: buildSchema(features),
    dictionary: { ...en, multi_column: multiColumnLocales.en },
    initialContent: content,
  } as never) as unknown as DocEditorInstance;
  if (!mount) return editor;
  const root = document.createElement("div");
  document.body.append(root);
  editor.mount(root);
  return editor;
}

function clipboard(data: Record<string, string>) {
  return { types: Object.keys(data), getData: (type: string) => data[type] ?? "" } as unknown as DataTransfer;
}

function paste(editor: DocEditorInstance, data: Record<string, string>) {
  const defaultPasteHandler = vi.fn(() => true);
  docPasteHandler({ event: { clipboardData: clipboard(data) } as ClipboardEvent, editor, defaultPasteHandler });
  return defaultPasteHandler;
}

function execCommand(impl: () => boolean) {
  Object.defineProperty(document, "execCommand", { value: vi.fn(impl), configurable: true });
}

function copied(editor: DocEditorInstance, blocks: unknown[]) {
  let html = "";
  execCommand((): boolean => {
    const event = new Event("copy", { cancelable: true }) as ClipboardEvent;
    Object.defineProperty(event, "clipboardData", {
      value: { setData: (type: string, value: string) => type === "text/html" && (html = value) },
    });
    window.dispatchEvent(event);
    return true;
  });
  return copyBlocksToClipboard(editor as never, blocks as never).then((ok) => ({ ok, html }));
}

afterEach(() => {
  vi.restoreAllMocks();
  document.body.innerHTML = "";
});

describe("copy a block from a doc and paste it into a resource page", () => {
  it("keeps a callout and its nested text, with fresh ids", async () => {
    const doc = editorWith([callout], EDITOR_PRESETS.document, false);
    const { ok, html } = await copied(doc, [doc.document[0]]);
    expect(ok).toBe(true);
    expect(html).toContain(BLOCKS_ATTR);
    expect(html).toContain("Our mission");

    const hub = editorWith([{ type: "paragraph", content: [text("Intro")] }, { type: "paragraph" }], EDITOR_PRESETS.resource);
    hub.setTextCursorPosition(hub.document[1]!, "start");
    expect(paste(hub, { "text/html": html })).not.toHaveBeenCalled();

    expect(hub.document.map((b) => b.type)).toEqual(["paragraph", "callout"]);
    const pasted = hub.document[1]!;
    expect(pasted.id).not.toBe("c1");
    expect(pasted.content).toMatchObject([{ text: "Our mission" }]);
    expect(pasted.children[0]!.content).toMatchObject([{ text: "To elevate" }]);
  });

  it("lands after the cursor's block when that line has text", async () => {
    const source = editorWith([callout], EDITOR_PRESETS.resource, false);
    const { html } = await copied(source, [source.document[0]]);
    const hub = editorWith([{ type: "paragraph", content: [text("A")] }, { type: "paragraph", content: [text("B")] }], EDITOR_PRESETS.resource);
    hub.setTextCursorPosition(hub.document[0]!, "end");
    paste(hub, { "text/html": html });
    expect(hub.document.map((b) => b.type)).toEqual(["paragraph", "callout", "paragraph"]);
  });

  it("leaves ordinary HTML and a damaged marker to the usual paste", () => {
    const hub = editorWith([{ type: "paragraph" }], EDITOR_PRESETS.resource);
    expect(paste(hub, { "text/html": "<p>plain</p>" })).toHaveBeenCalled();
    expect(paste(hub, { "text/html": `<div ${BLOCKS_ATTR}="%E0%A4%A">x</div>` })).toHaveBeenCalled();
  });

  it("falls back to the usual paste when nothing copied fits the editor", () => {
    const notes = editorWith([{ type: "paragraph" }], EDITOR_PRESETS.notes);
    const html = blocksToClipboardHtml([{ type: "pageBreak", props: {}, children: [] }], "");
    expect(paste(notes, { "text/html": html })).toHaveBeenCalled();
  });
});

describe("copyBlocksToClipboard", () => {
  it("writes HTML and Markdown through the async clipboard when the copy event can't", async () => {
    const editor = editorWith([callout], EDITOR_PRESETS.resource, false);
    execCommand(() => false);
    const write = vi.fn(async () => {});
    vi.stubGlobal("ClipboardItem", class { constructor(public items: Record<string, Blob>) {} });
    Object.defineProperty(navigator, "clipboard", { value: { write }, configurable: true });
    expect(await copyBlocksToClipboard(editor as never, [editor.document[0]] as never)).toBe(true);
    const item = (write.mock.calls[0] as unknown as [{ items: Record<string, Blob> }[]])[0][0]!;
    expect(Object.keys(item.items)).toEqual(["text/html", "text/plain"]);
    expect(await item.items["text/html"]!.text()).toContain(BLOCKS_ATTR);
    vi.unstubAllGlobals();
  });

  it("reports failure when no clipboard is available", async () => {
    const editor = editorWith([callout], EDITOR_PRESETS.resource, false);
    execCommand(() => false);
    Object.defineProperty(navigator, "clipboard", { value: undefined, configurable: true });
    expect(await copyBlocksToClipboard(editor as never, [editor.document[0]] as never)).toBe(false);
  });
});

describe("clipboard markup", () => {
  it("round-trips blocks without their ids, including quotes and ampersands", () => {
    const html = blocksToClipboardHtml([{ ...callout, content: [text(`"Fish" & chips`)] }], "<p>x</p>");
    const [block] = blocksFromClipboardHtml(html)!;
    expect(block!.id).toBeUndefined();
    expect(block!.children![0]!.id).toBeUndefined();
    expect(block!.content).toEqual([text(`"Fish" & chips`)]);
  });

  it("is null for HTML without the marker or with a non-array payload", () => {
    expect(blocksFromClipboardHtml("<p>x</p>")).toBeNull();
    expect(blocksFromClipboardHtml(`<div ${BLOCKS_ATTR}="${encodeURIComponent("{}")}"></div>`)).toBeNull();
  });
});

describe("fitBlocksToSchema", () => {
  const schema = { schema: { blockSchema: { paragraph: {}, callout: {} }, inlineContentSchema: { text: {}, link: {} } } };

  it("keeps the children of a block type the editor lacks and drops the block", () => {
    const fitted = fitBlocksToSchema(
      [{ type: "task", props: {}, children: [{ type: "paragraph", props: {}, content: [text("kept")], children: [] }] }],
      schema,
    );
    expect(fitted).toEqual([{ type: "paragraph", props: {}, content: [text("kept")], children: [] }]);
  });

  it("drops inline items the editor lacks, inside links too", () => {
    const [block] = fitBlocksToSchema(
      [
        {
          type: "paragraph",
          props: {},
          content: [text("Hi "), { type: "mention", props: { id: "u1" } }, { type: "link", href: "/x", content: [text("x"), { type: "mention" }] }],
          children: [],
        },
      ],
      schema,
    );
    expect(block!.content).toEqual([text("Hi "), { type: "link", href: "/x", content: [text("x")] }]);
  });

  it("clears an Enhance mark and keeps other background colors", () => {
    const fitted = fitBlocksToSchema(
      [
        { type: "paragraph", props: { backgroundColor: "enhance-added" }, children: [] },
        { type: "paragraph", props: { backgroundColor: "blue" }, children: [] },
      ],
      schema,
    );
    expect(fitted.map((b) => b.props!.backgroundColor)).toEqual(["default", "blue"]);
  });
});
