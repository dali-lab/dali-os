import { blockOwnText } from "~/components/doc/schema/configs";
import type { RenderSlide } from "~/components/slides/deck/snapshot";
import { clipAtWord, previewBlocks } from "~/drive/lib/note-preview";

export type PreviewLine = {
  kind: "heading" | "text" | "bullet" | "number" | "check" | "quote";
  text: string;
  depth?: number;
  checked?: boolean;
  /** Its place in a numbered list. */
  number?: number;
};
export type PreviewQuestion = { label: string; options?: string[] };

/** What a Drive card draws of an item's own content. */
export type CardPreview =
  | { type: "text"; lines: PreviewLine[]; tabs?: string[] }
  | { type: "table"; rows: string[][] }
  | { type: "form"; questions: PreviewQuestion[] }
  | { type: "slide"; themeId: string; slide: RenderSlide };

const MAX_LINES = 14;
const MAX_CHARS = 200;
const MAX_DEPTH = 2;

const KINDS: Record<string, PreviewLine["kind"]> = {
  heading: "heading",
  bulletListItem: "bullet",
  numberedListItem: "number",
  checkListItem: "check",
  quote: "quote",
};

type Block = { type?: string; props?: Record<string, unknown>; content?: unknown; children?: unknown[] };

export const clip = (text: string) => clipAtWord(text, MAX_CHARS);

const sameText = (a: string, b: string) => clip(a).toLowerCase() === clip(b).toLowerCase();

/** The start of a document, as the lines a small card draws, without an opening heading that repeats the card's `title`. */
export function previewLines(blocks: readonly Block[], title = ""): PreviewLine[] {
  const lines: PreviewLine[] = [];
  const walk = (siblings: readonly Block[], depth: number) => {
    let number = 0;
    for (const block of siblings) {
      const kind = KINDS[block.type ?? ""] ?? "text";
      number = kind === "number" ? number + 1 : 0;
      const text = clip(blockOwnText(block as never));
      if (text) {
        lines.push({
          kind,
          text,
          ...(depth ? { depth } : {}),
          ...(kind === "number" ? { number } : {}),
          ...(kind === "check" ? { checked: block.props?.checked === true } : {}),
        });
      }
      walk((block.children ?? []) as Block[], Math.min(depth + 1, MAX_DEPTH));
    }
  };
  walk(previewBlocks(blocks), 0);
  const repeatsTitle = lines[0]?.kind === "heading" && sameText(lines[0].text, title);
  return lines.slice(repeatsTitle ? 1 : 0, MAX_LINES);
}
