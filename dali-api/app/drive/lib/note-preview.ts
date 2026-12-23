import { blockOwnText } from "~/components/doc/schema/configs";
import { markOfProps } from "~/components/meeting-recorder/enhance-plan";

export const NOTE_PREVIEW_WIDTH = 1200;
export const NOTE_PREVIEW_HEIGHT = 630;

const MAX_DESCRIPTION = 300;
const MAX_BLOCKS = 14;
const TEXT_BLOCKS = new Set([
  "paragraph",
  "heading",
  "bulletListItem",
  "numberedListItem",
  "checkListItem",
  "quote",
  "callout",
]);

type PreviewBlock = { type?: string; props?: Record<string, unknown>; content?: unknown; children?: unknown[] };

const isToggle = (block: PreviewBlock) => block.props?.isToggleable === true;

function keepBlock<B extends PreviewBlock>(block: B): B[] {
  if (!TEXT_BLOCKS.has(block.type ?? "") || isToggle(block) || markOfProps(block.props)) return [];
  return [{ ...block, children: ((block.children ?? []) as B[]).flatMap(keepBlock) }];
}

/** The note's opening text for a link preview: no media, toggles (the transcript is one) or Enhance suggestions nobody has kept. */
export function previewBlocks<B extends PreviewBlock>(blocks: readonly B[]): B[] {
  return blocks
    .flatMap(keepBlock)
    .filter((block) => blockOwnText(block as never).trim() || (block.children?.length ?? 0) > 0)
    .slice(0, MAX_BLOCKS);
}

/** The first paragraph, cut at a word, or null when the note has none. */
export function previewDescription(blocks: readonly PreviewBlock[]): string | null {
  const text = previewBlocks(blocks)
    .filter((block) => block.type === "paragraph")
    .map((block) => blockOwnText(block as never).replace(/\s+/g, " ").trim())
    .find(Boolean);
  if (!text) return null;
  if (text.length <= MAX_DESCRIPTION) return text;
  return `${text.slice(0, MAX_DESCRIPTION - 1).replace(/\s+\S*$/, "")}…`;
}
