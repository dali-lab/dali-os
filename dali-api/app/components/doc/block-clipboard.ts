import { ENHANCE_MARK_ADDED, ENHANCE_MARK_PRIOR } from "~/components/meeting-recorder/enhance-plan";

export const BLOCKS_ATTR = "data-dali-blocks";

type BlockJson = {
  id?: unknown;
  type?: unknown;
  props?: Record<string, unknown>;
  content?: unknown;
  children?: BlockJson[];
  [key: string]: unknown;
};

type ClipboardEditor = {
  schema: { blockSchema: Record<string, unknown>; inlineContentSchema: Record<string, unknown> };
  blocksToHTMLLossy: (blocks: never) => string;
  blocksToMarkdownLossy: (blocks: never) => string;
};

export function stripIds(block: BlockJson): BlockJson {
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  const { id: _id, ...rest } = block;
  if (Array.isArray(rest.children)) rest.children = rest.children.map(stripIds);
  return rest;
}

export function blocksToClipboardHtml(blocks: BlockJson[], html: string): string {
  return `<div ${BLOCKS_ATTR}="${encodeURIComponent(JSON.stringify(blocks.map(stripIds)))}">${html}</div>`;
}

export function blocksFromClipboardHtml(html: string): BlockJson[] | null {
  const match = new RegExp(`${BLOCKS_ATTR}="([^"]*)"`).exec(html);
  if (!match) return null;
  try {
    const parsed: unknown = JSON.parse(decodeURIComponent(match[1]!));
    return Array.isArray(parsed) ? (parsed as BlockJson[]) : null;
  } catch {
    return null;
  }
}

const ENHANCE_MARKS: unknown[] = [ENHANCE_MARK_ADDED, ENHANCE_MARK_PRIOR];

function fitInline(content: unknown, inlineSchema: Record<string, unknown>): unknown {
  if (!Array.isArray(content)) return content;
  return content.flatMap((item: { type?: string; content?: unknown }) => {
    if (item.type === "text") return [item];
    if (item.type === "link") return [{ ...item, content: fitInline(item.content, inlineSchema) }];
    return typeof item.type === "string" && item.type in inlineSchema ? [item] : [];
  });
}

/** Keeps what the target editor can hold: unknown blocks give way to their children, unknown inline items drop, Enhance marks clear. */
export function fitBlocksToSchema(blocks: BlockJson[], editor: Pick<ClipboardEditor, "schema">): BlockJson[] {
  const { blockSchema, inlineContentSchema } = editor.schema;
  return blocks.flatMap((block) => {
    const children = fitBlocksToSchema(Array.isArray(block.children) ? block.children : [], editor);
    if (typeof block.type !== "string" || !(block.type in blockSchema)) return children;
    const props = block.props && ENHANCE_MARKS.includes(block.props.backgroundColor)
      ? { ...block.props, backgroundColor: "default" }
      : block.props;
    return [{ ...stripIds(block), props, content: fitInline(block.content, inlineContentSchema), children }];
  });
}

function copyWithEvent(formats: Record<string, string>): boolean {
  let written = false;
  const onCopy = (event: ClipboardEvent) => {
    if (!event.clipboardData) return;
    event.preventDefault();
    event.stopImmediatePropagation();
    for (const [type, value] of Object.entries(formats)) event.clipboardData.setData(type, value);
    written = true;
  };
  window.addEventListener("copy", onCopy, true);
  try {
    document.execCommand("copy");
  } catch {
    written = false;
  } finally {
    window.removeEventListener("copy", onCopy, true);
  }
  return written;
}

/** Puts blocks on the clipboard so another DALI OS editor pastes them whole; other apps get HTML and Markdown. */
export async function copyBlocksToClipboard(editor: ClipboardEditor, blocks: BlockJson[]): Promise<boolean> {
  const html = blocksToClipboardHtml(blocks, editor.blocksToHTMLLossy(blocks as never));
  const text = editor.blocksToMarkdownLossy(blocks as never);
  if (copyWithEvent({ "text/html": html, "text/plain": text })) return true;
  if (typeof ClipboardItem === "undefined" || !navigator.clipboard?.write) return false;
  try {
    await navigator.clipboard.write([
      new ClipboardItem({
        "text/html": new Blob([html], { type: "text/html" }),
        "text/plain": new Blob([text], { type: "text/plain" }),
      }),
    ]);
    return true;
  } catch {
    return false;
  }
}

type PasteEditor = Pick<ClipboardEditor, "schema"> & {
  getTextCursorPosition: () => { block: { type: string; content?: unknown } };
  insertBlocks: (blocks: never, ref: never, placement: "after") => unknown[];
  replaceBlocks: (remove: never, insert: never) => unknown;
  transact: (fn: () => void) => void;
};

/** Pastes blocks copied with copyBlocksToClipboard after the cursor's block, or in place of an empty line. False when the clipboard holds none this editor can take. */
export function pasteCopiedBlocks(editor: PasteEditor, data: DataTransfer | null): boolean {
  if (!data?.types.includes("text/html")) return false;
  const copied = blocksFromClipboardHtml(data.getData("text/html"));
  if (!copied) return false;
  const blocks = fitBlocksToSchema(copied, editor);
  if (!blocks.length) return false;
  const here = editor.getTextCursorPosition().block;
  const blank = here.type === "paragraph" && Array.isArray(here.content) && here.content.length === 0;
  editor.transact(() => {
    if (blank) editor.replaceBlocks([here] as never, blocks as never);
    else editor.insertBlocks(blocks as never, here as never, "after");
  });
  return true;
}
