// Server-side BlockNote codec: the ONE place the server builds a BlockNote
// schema and talks to @blocknote/server-util. Every server read/write of a
// collaborative document flows through the helpers here.
//
// The schema wraps the SAME shared config objects the client editor uses
// (app/components/doc/schema/configs.ts) with the CORE (non-React) spec
// factories — React specs crash dev-mode React on the server (async teardown
// reads window.event after jsdom is gone; proven in the migration spike).
//
// Block JSON ("DocBlock") is the canonical document shape on the server:
// stored in source columns by sync-back, returned by readDocAsBlocks, consumed
// by every exporter.

import {
  BlockNoteSchema,
  createBlockSpec,
  createInlineContentSpec,
  createPageBreakBlockSpec,
  defaultBlockSpecs,
  defaultInlineContentSpecs,
  defaultStyleSpecs,
} from "@blocknote/core";
import { ServerBlockNoteEditor } from "@blocknote/server-util";
import { getDocument } from "@blocknote/server-util/dom";
import { withMultiColumn } from "@blocknote/xl-multi-column";
import { randomUUID } from "node:crypto";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import type * as Y from "yjs";
import {
  calloutConfig,
  componentConfig,
  embedConfig,
  mentionConfig,
  pageMentionConfig,
  signingFieldConfigs,
  taskMentionConfig,
  taskConfig,
  variableConfig,
} from "~/components/doc/schema/configs";
import {
  fieldCaption,
  fieldDisplayText,
  variableDisplayText,
  type SigningFieldType,
} from "~/lib/signing-fields";
import { sanitizeRichEmailHtml, htmlToPlainText, NOTIFICATION_BODY_MAX } from "~/lib/email";
import { createMediaImageSpec, createMediaVideoSpec, markdownImageTag, MD_URL_MARKS, MD_WIDTH_MARK } from "~/components/doc/schema/media";
import { categorize } from "~/lib/file-type";
import { parseVideoEmbed } from "~/lib/video-embed";
import { parseComponentData, safeHref } from "~/components/doc/components/kinds";
import { ComponentView } from "~/components/doc/components/views";
import { linksToInlineRefs, mapInlineArrays, type InlineArrayKind } from "./inline-refs";

export { BLOCKNOTE_FRAGMENT, LEGACY_PM_FRAGMENT } from "~/components/doc/schema/configs";

// ---------------------------------------------------------------------------
// Loose structural block types. Deliberately not the @blocknote/core generics:
// block JSON crosses JSON columns, MCP payloads, and the conversion mapper,
// none of which can carry the schema's type parameters. The server-util
// boundary casts.

export interface DocInline {
  type: string;
  text?: string;
  styles?: Record<string, unknown>;
  href?: string;
  content?: DocInline[];
  props?: Record<string, unknown>;
}

export interface DocTableCell {
  type: "tableCell";
  props?: Record<string, unknown>;
  content: DocInline[];
}

export interface DocTableContent {
  type: "tableContent";
  columnWidths?: (number | null | undefined)[];
  headerRows?: number;
  headerCols?: number;
  // Cells may be full tableCell objects (Y round-trip normal form) or bare
  // inline arrays (partial form) — walkers must accept both.
  rows: { cells: (DocTableCell | DocInline[])[] }[];
}

export interface DocBlock {
  id: string;
  type: string;
  props: Record<string, unknown>;
  content?: DocInline[] | DocTableContent | string;
  children: DocBlock[];
}

// ---------------------------------------------------------------------------
// Core (non-React) specs over the shared configs. Renders are used by the
// HTML/Markdown serializers.

const mentionSpec = createInlineContentSpec(mentionConfig, {
  render: (ic) => {
    const dom = document.createElement("span");
    dom.setAttribute("data-mention-id", ic.props.id);
    dom.textContent = `@${ic.props.label}`;
    return { dom };
  },
});

const pageMentionSpec = createInlineContentSpec(pageMentionConfig, {
  render: (ic) => {
    const dom = document.createElement("span");
    dom.setAttribute("data-page-mention-id", ic.props.pageId);
    dom.textContent = ic.props.label || "Untitled";
    return { dom };
  },
});

const taskMentionSpec = createInlineContentSpec(taskMentionConfig, {
  render: (ic) => {
    const dom = document.createElement("a");
    dom.setAttribute("data-task-mention-id", ic.props.taskId);
    if (ic.props.taskId && ic.props.projectId) {
      dom.setAttribute(
        "href",
        `/projects/${ic.props.projectId}?tab=progress&task=${ic.props.taskId}`,
      );
    }
    dom.textContent = ic.props.label || "Untitled task";
    return { dom };
  },
});

const signingFieldSpecs = Object.fromEntries(
  signingFieldConfigs.map((config) => [
    config.type,
    createInlineContentSpec(config, {
      render: (ic) => {
        const dom = document.createElement("span");
        const type = config.type as SigningFieldType;
        const label = typeof ic.props.label === "string" ? ic.props.label.trim() : "";
        const text = fieldDisplayText(type, ic.props.value);
        // Checkbox: glyph + its label. Non-checkbox: the captured value, else a
        // signature line captioned with the field's kind ("(Signature)", …).
        dom.textContent =
          type === "checkboxField"
            ? label
              ? `${text} ${label}`
              : text
            : text || `__________ (${fieldCaption(type, label)})`;
        return { dom };
      },
    }),
  ]),
);

const variableSpec = createInlineContentSpec(variableConfig, {
  render: (ic) => {
    const dom = document.createElement("span");
    dom.textContent = variableDisplayText(ic.props.name, ic.props.value);
    return { dom };
  },
});

const calloutSpec = createBlockSpec(calloutConfig, {
  render: (block) => {
    const dom = document.createElement("div");
    dom.setAttribute("data-callout", "");
    const emoji = document.createElement("span");
    emoji.textContent = String(block.props.emoji ?? "");
    dom.appendChild(emoji);
    const contentDOM = document.createElement("div");
    dom.appendChild(contentDOM);
    return { dom, contentDOM };
  },
})();

// Bookmark/embed: renders as an anchor card so export / version-history HTML
// keeps the link (content: "none" — no contentDOM).
const taskSpec = createBlockSpec(taskConfig, {
  render: (block) => {
    const taskId = String(block.props.taskId ?? "");
    const projectId = String(block.props.projectId ?? "");
    const dom = document.createElement("a");
    dom.setAttribute("data-task-id", taskId);
    if (taskId && projectId) {
      dom.setAttribute("href", `/projects/${projectId}?tab=progress&task=${taskId}`);
    }
    dom.textContent = String(block.props.label ?? "") || "Untitled task";
    return { dom };
  },
})();

const embedSpec = createBlockSpec(embedConfig, {
  render: (block) => {
    const url = String(block.props.url ?? "");
    const title = String(block.props.title ?? "");
    const dom = document.createElement("a");
    dom.setAttribute("data-embed", "");
    if (url) {
      dom.setAttribute("href", url);
      dom.setAttribute("target", "_blank");
      dom.setAttribute("rel", "noopener noreferrer");
    }
    let label = title;
    if (!label && url) {
      try {
        label = new URL(url).hostname.replace(/^www\./, "");
      } catch {
        label = url;
      }
    }
    dom.textContent = label || url;
    return { dom };
  },
})();

// Component library block: the same React view the editor shows, rendered to
// a string. Custom code is left out of exports (forExport) — see views.tsx.
function renderComponent(block: { props: { kind?: unknown; data?: unknown } }) {
  const kind = String(block.props.kind ?? "");
  const dom = document.createElement("div");
  dom.setAttribute("data-component", kind);
  dom.innerHTML = renderToStaticMarkup(
    createElement(ComponentView, {
      kind,
      data: parseComponentData(kind, String(block.props.data ?? "")),
      forExport: true,
    }),
  );
  return { dom };
}

const componentSpec = createBlockSpec(componentConfig, {
  render: renderComponent,
  toExternalHTML: renderComponent,
})();

// defaultBlockSpecs includes file and video (and audio, which the app never
// uses but keeping it in the server schema is harmless — it ensures blocks
// authored by external tools are preserved, not stripped on server read).
// withMultiColumn is applied UNCONDITIONALLY here, unlike the client's
// feature-gated buildSchema: the server schema is the superset every read goes
// through, and a column block missing from it would be stripped out of any
// document the server touches (export, version history, sync-back). The column
// specs are built with the core createBlockSpecFromTiptapNode — no React — so
// they are safe under the jsdom conversions below.
const buildServerSchema = (media: { markdown?: boolean }) => withMultiColumn(BlockNoteSchema.create({
  blockSpecs: { ...defaultBlockSpecs, image: createMediaImageSpec(media), video: createMediaVideoSpec(media), callout: calloutSpec, embed: embedSpec, component: componentSpec, task: taskSpec, pageBreak: createPageBreakBlockSpec() },
  inlineContentSpecs: {
    ...defaultInlineContentSpecs,
    mention: mentionSpec,
    pageMention: pageMentionSpec,
    taskMention: taskMentionSpec,
    ...signingFieldSpecs,
    variable: variableSpec,
  },
  styleSpecs: { ...defaultStyleSpecs },
}));

export const serverSchema = buildServerSchema({});

// ---------------------------------------------------------------------------
// server-util leaves its window and document on globalThis, which would make
// server rendering think it is in a browser. Each conversion puts them there
// itself and takes them away again, so conversions run one at a time.

let serverDocument: Document | null = null;

function conversionDocument(): Document {
  if (!serverDocument) {
    serverDocument = getDocument();
    // BlockNote's toggle blocks read localStorage, which throws on jsdom's opaque origin.
    Object.defineProperty(serverDocument.defaultView, "localStorage", {
      value: { getItem: () => null, setItem: () => {}, removeItem: () => {} },
    });
  }
  return serverDocument;
}

async function withServerDom<T>(fn: () => Promise<T>): Promise<T> {
  const document = conversionDocument();
  const dom = { window: document.defaultView, document };
  const names = Object.keys(dom) as (keyof typeof dom)[];
  const before = names.map((name) => [name, Object.getOwnPropertyDescriptor(globalThis, name)] as const);
  for (const name of names) {
    Object.defineProperty(globalThis, name, { value: dom[name], configurable: true, writable: true });
  }
  try {
    return await fn();
  } finally {
    for (const [name, descriptor] of before) {
      if (descriptor) Object.defineProperty(globalThis, name, descriptor);
      else delete (globalThis as Record<string, unknown>)[name];
    }
  }
}

let editorSingleton: ServerBlockNoteEditor<any, any, any> | null = null;
let markdownEditorSingleton: ServerBlockNoteEditor<any, any, any> | null = null;

function createServerEditor(schema: unknown): ServerBlockNoteEditor<any, any, any> {
  return ServerBlockNoteEditor.create({ schema: schema as any }, conversionDocument());
}

export function getServerEditor(): ServerBlockNoteEditor<any, any, any> {
  editorSingleton ??= createServerEditor(serverSchema);
  return editorSingleton;
}

function getMarkdownEditor(): ServerBlockNoteEditor<any, any, any> {
  markdownEditorSingleton ??= createServerEditor(buildServerSchema({ markdown: true }));
  return markdownEditorSingleton;
}

let conversionChain: Promise<unknown> = Promise.resolve();

function serialized<T>(fn: () => Promise<T>): Promise<T> {
  const run = () => withServerDom(fn);
  const next = conversionChain.then(run, run);
  conversionChain = next.then(
    () => undefined,
    () => undefined,
  );
  return next;
}

// ---------------------------------------------------------------------------
// Conversions

// BlockNote mirrors every block prop onto the rendered element as a data-*
// attribute, which for a component is its whole raw `data` JSON — unsafe links
// and custom code included. The rendered view is the only form that leaves the
// server. Attribute values are escaped, so a quote can't end the match early.
function stripComponentData(html: string): string {
  return html.replace(/ data-data="[^"]*"/g, "");
}

const ENTITIES: Record<string, string> = { "&quot;": '"', "&lt;": "<", "&gt;": ">", "&nbsp;": "\u00a0", "&amp;": "&" };
const decodeAttr = (value: string) => value.replace(/&(?:quot|lt|gt|nbsp|amp);/g, (e) => ENTITIES[e]!);
const encodeAttr = (value: string) => value.replace(/&/g, "&amp;").replace(/"/g, "&quot;");

// Quotes are only escaped inside attributes, so attributes are matched tag by
// tag: the same text in the document's body is left as written.
function stripUnsafeLinks(html: string): string {
  return html.replace(/<[a-z](?:[^>"]|"[^"]*")*>/gi, (tag) =>
    tag
      .replace(/ href="([^"]*)"/g, (_attr, value: string) => {
        const href = safeHref(decodeAttr(value));
        return href ? ` href="${encodeAttr(href)}"` : "";
      })
      .replace(/ (?:src|data-url)="([^"]*)"/g, (attr, value: string) =>
        /^(?:javascript|vbscript):/i.test(decodeAttr(value).replace(/[\u0000-\u0020]/g, "")) ? "" : attr,
      ),
  );
}

const cleanHtml = (html: string) => stripUnsafeLinks(stripComponentData(html));

/** Blocks → simplified semantic HTML (blocksToHTMLLossy — the right dialect
 * for docx export, education description panes, and the public site). */
export function blocksToHtml(blocks: DocBlock[]): Promise<string> {
  if (blocks.length === 0) return Promise.resolve("");
  return serialized(() => getServerEditor().blocksToHTMLLossy(blocks as any)).then(cleanHtml);
}

/** Blocks → the FULL BlockNote editor DOM (blocksToFullHTML), carrying the
 * editor's `bn-*` classes + data attributes. Paired with @blocknote/core's
 * stylesheet this renders like the on-screen editor — the dialect the PDF
 * exporter feeds to headless Chromium. */
export function blocksToFullHtml(blocks: DocBlock[]): Promise<string> {
  if (blocks.length === 0) return Promise.resolve("");
  return serialized(() => getServerEditor().blocksToFullHTML(blocks as any)).then(cleanHtml);
}

/** Announcement body → { html, text }: email-safe sanitized HTML for the email
 * channel plus a plain-text mirror for the in-app feed and Slack DM. One
 * conversion, shared by instant and scheduled sends. */
export async function renderAnnouncementBody(
  blocks: DocBlock[],
): Promise<{ html: string; text: string }> {
  const html = sanitizeRichEmailHtml(await blocksToHtml(blocks));
  // Capped: this text lands in Notification.body and a Slack DM, not in an
  // email text part.
  return { html, text: htmlToPlainText(html, { maxLength: NOTIFICATION_BODY_MAX }) };
}

const CELL_BREAK = "\uE000";
const REF_TYPES = new Set(["mention", "pageMention", "taskMention"]);

export interface MarkdownOptions {
  inlineRefs?: boolean;
}

function refLink(inline: DocInline): DocInline | null {
  const props = inline.props ?? {};
  const label = String(props.label ?? "");
  const link = (href: string, text: string): DocInline => ({
    type: "link",
    href,
    content: [{ type: "text", text, styles: {} }],
  });
  if (inline.type === "mention" && props.id) return link(`/members/${props.id}`, `@${label}`);
  if (inline.type === "pageMention" && props.pageId) return link(`/documents/${props.pageId}`, label || "Untitled");
  if (inline.type === "taskMention" && props.taskId && props.projectId) {
    return link(`/projects/${props.projectId}?tab=progress&task=${props.taskId}`, label || "Untitled task");
  }
  return null;
}

function prepareInlines(inlines: DocInline[], kind: InlineArrayKind, options: MarkdownOptions): DocInline[] {
  const clean = (text: string) => text.replaceAll(CELL_BREAK, "");
  return inlines.map((inline) => {
    if (REF_TYPES.has(inline.type) && typeof inline.props?.label === "string") {
      const label = clean(inline.props.label);
      const ref = { ...inline, props: { ...inline.props, label: kind === "cell" ? label.replaceAll("\n", " ") : label } };
      return (options.inlineRefs && refLink(ref)) || ref;
    }
    const next = { ...inline };
    if (typeof next.text === "string") {
      next.text = kind === "cell" ? clean(next.text).replaceAll("\n", CELL_BREAK) : clean(next.text);
    }
    if (Array.isArray(next.content)) next.content = prepareInlines(next.content, kind, options);
    return next;
  });
}

const MARKED_IMAGE = new RegExp(`!\\[(?:${MD_WIDTH_MARK}(\\d+)${MD_WIDTH_MARK})?([^\\]\\n]*)\\]\\(([^()\\s]*)\\)`, "g");
const UNMARK_URL = new RegExp(`[${Object.values(MD_URL_MARKS).join("")}]`, "g");
const MARK_CHARS = Object.fromEntries(Object.entries(MD_URL_MARKS).map(([char, mark]) => [mark, char]));

function writeMarkedImages(markdown: string): string {
  return markdown.replace(MARKED_IMAGE, (whole, width: string | undefined, alt: string, url: string) => {
    const plain = url.replace(UNMARK_URL, (mark) => MARK_CHARS[mark]!);
    if (width) return markdownImageTag(plain, alt, width);
    return plain === url ? whole : `![${alt}](<${plain}>)`;
  });
}

/** Blocks → Markdown. Custom inline nodes serialize as their plain-text form
 * unless `inlineRefs` is set, which writes user, page and task mentions as
 * links that `markdownToBlocks(md, { inlineRefs: true })` turns back into chips. */
export function blocksToMarkdown(blocks: DocBlock[], options: MarkdownOptions = {}): Promise<string> {
  if (blocks.length === 0) return Promise.resolve("");
  const prepared = mapInlineArrays(blocks, (inlines, kind) => prepareInlines(inlines, kind, options));
  return serialized(() => getMarkdownEditor().blocksToMarkdownLossy(prepared as any)).then((markdown) =>
    writeMarkedImages(markdown.replaceAll(CELL_BREAK, "<br>")),
  );
}

/** Markdown → blocks. Empty/whitespace input yields a single empty paragraph
 * (BlockNote's empty-document normal form). */
export function markdownToBlocks(markdown: string, options: MarkdownOptions = {}): Promise<DocBlock[]> {
  return serialized(async () => {
    const blocks = restoreVideos((await getServerEditor().tryParseMarkdownToBlocks(markdown)) as unknown as DocBlock[]);
    return options.inlineRefs ? linksToInlineRefs(blocks) : blocks;
  });
}

// An upload's filename sits in the raw route's `key`, not its path.
function urlFileName(url: string): string {
  try {
    const parsed = new URL(url, "http://localhost");
    return parsed.searchParams.get("key") ?? parsed.pathname;
  } catch {
    return "";
  }
}

function isVideoImage(block: DocBlock): boolean {
  if (block.type !== "image") return false;
  const url = String(block.props?.url ?? "");
  if (parseVideoEmbed(url)) return true;
  const names = [urlFileName(url), String(block.props?.name ?? "")];
  return names.some((fileName) => categorize({ fileName }) === "video");
}

// Markdown has no video syntax, so a video arrives as an image.
function restoreVideos(blocks: DocBlock[]): DocBlock[] {
  return blocks.map((block) => ({
    ...block,
    type: isVideoImage(block) ? "video" : block.type,
    children: restoreVideos(block.children ?? []),
  }));
}

/** Write blocks into a Y.XmlFragment. REPLACE semantics: server-util diffs the
 * fragment to match the given blocks, so this is
 * safe on both fresh and already-populated fragments. Callers must run inside
 * the owning doc's transaction context where one exists. */
export function blocksToFragment(blocks: DocBlock[], fragment: Y.XmlFragment): void {
  getServerEditor().blocksToYXmlFragment(blocks as any, fragment);
}

/** Read a Y.XmlFragment as blocks. Empty fragment → []. */
export function fragmentToBlocks(fragment: Y.XmlFragment): DocBlock[] {
  if (fragment.length === 0) return [];
  return getServerEditor().yXmlFragmentToBlocks(fragment) as unknown as DocBlock[];
}

/** One paragraph block per line of plain text — the seed shape for rooms whose
 * source column is a plain-text field (hiring reviews, prep notes). */
export function plainTextToBlocks(text: string): DocBlock[] {
  return text.split("\n").map((line) => ({
    id: randomUUID(),
    type: "paragraph",
    props: { backgroundColor: "default", textColor: "default", textAlignment: "left" },
    content: line ? [{ type: "text", text: line, styles: {} }] : [],
    children: [],
  }));
}
