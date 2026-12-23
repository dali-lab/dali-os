import { describe, expect, it } from "vitest";
import { buildInlineContent } from "~/components/doc/enhance-render";
import { previewBlocks, previewDescription } from "~/drive/lib/note-preview";

const block = (type: string, text: string, props: Record<string, unknown> = {}, children: unknown[] = []) => ({
  type,
  props,
  content: [{ type: "text", text }],
  children,
});
const citedContent = (text: string) =>
  (buildInlineContent(text, [12, 340], "/documents/p1", "rec1", () => "Ada") as { type: string; content?: unknown }[]).map((part) =>
    part.type === "link" ? { ...part, content: [{ type: "text", text: part.content, styles: {} }] } : part,
  );
const texts = (blocks: ReturnType<typeof block>[]) => blocks.map((b) => b.content[0]!.text);

describe("previewBlocks", () => {
  it("keeps text and its nested lines, in order", () => {
    const blocks = [block("heading", "Scope"), block("bulletListItem", "Widgets", {}, [block("bulletListItem", "Inline")])];
    expect(previewBlocks(blocks)).toEqual(blocks);
  });

  it("leaves out suggestions nobody has kept, at any depth", () => {
    const pending = { backgroundColor: "enhance-added" };
    const out = previewBlocks([
      block("paragraph", "Pending", pending),
      block("bulletListItem", "Kept", {}, [block("bulletListItem", "Pending child", pending)]),
    ]);
    expect(texts(out)).toEqual(["Kept"]);
    expect(out[0]!.children).toEqual([]);
  });

  it("leaves out the transcript toggle, media, custom blocks and empty lines", () => {
    const transcript = block("heading", "Transcript", { isToggleable: true }, [block("paragraph", "[00:01] Ada: hi")]);
    const out = previewBlocks([transcript, block("image", ""), block("component", ""), block("paragraph", " "), block("paragraph", "Hi")]);
    expect(texts(out)).toEqual(["Hi"]);
  });

  it("leaves out transcript citations but keeps ordinary links, at any depth", () => {
    const link = { type: "link", href: "https://example.com", content: [{ type: "text", text: "spec" }] };
    const cited = (text: string) => ({
      type: "bulletListItem",
      props: {},
      content: [...citedContent(text), link],
      children: [] as unknown[],
    });
    const out = JSON.stringify(previewBlocks([{ ...cited("Parent"), children: [cited("Child")] }]));
    expect(out).not.toMatch(/transcript=|Ada/);
    expect(out.match(/example\.com/g)).toHaveLength(2);
    expect(out).toMatch(/Parent.*Child/);
  });

  it("stops after the lines that fit", () => {
    expect(previewBlocks(Array.from({ length: 50 }, (_, i) => block("paragraph", `Line ${i}`)))).toHaveLength(14);
  });
});

describe("previewDescription", () => {
  it("is the opening paragraph, on one line", () => {
    expect(previewDescription([block("heading", "Scope"), block("paragraph", "Widgets\n ship  first."), block("paragraph", "Later")])).toBe(
      "Widgets ship first.",
    );
  });

  it("carries no transcript citations", () => {
    expect(previewDescription([{ type: "paragraph", props: {}, content: citedContent("Widgets ship first."), children: [] }])).toBe("Widgets ship first.");
  });

  it("is null rather than a later paragraph when the note opens with something else", () => {
    const rest = [block("heading", "Decisions"), block("bulletListItem", "Ship"), block("heading", "Tasks"), block("paragraph", "Email the partner")];
    expect(previewDescription(rest)).toBeNull();
    expect(previewDescription([block("paragraph", "Expanded summary", { backgroundColor: "enhance-added" }), ...rest])).toBeNull();
  });

  it("is null without a kept paragraph", () => {
    expect(previewDescription([])).toBeNull();
    expect(previewDescription([block("heading", "Scope"), block("paragraph", "Draft", { backgroundColor: "enhance-added" })])).toBeNull();
  });

  it("cuts long text at a word", () => {
    const out = previewDescription([block("paragraph", "word ".repeat(100))])!;
    expect(out.length).toBeLessThanOrEqual(300);
    expect(out).toMatch(/word…$/);
  });
});
