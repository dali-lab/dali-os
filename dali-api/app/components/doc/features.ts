// Capability model for the shared DocEditor — successor of the TipTap-era
// EditorFeatures/EDITOR_PRESETS (deleted app/components/editor/presets.ts),
// keeping the same feature keys and preset names so surface ports were
// mechanical.
//
// Pure data (no React, no BlockNote): safe to import anywhere, including
// server loaders that need to decide a surface's capabilities.

export interface Features {
  /** "@" typeahead + mention chips (stored {id, label}). */
  mentions?: boolean;
  /** Image block + paste/drop/file-panel upload to S3. */
  images?: boolean;
  /** File + video blocks — doc attachments, embedded video player. */
  files?: boolean;
  /** Rich extras: callout, table, toggle list — and their slash-menu items. */
  richBlocks?: boolean;
  /** The table block alone, for surfaces that want tables without callouts and toggles. richBlocks includes it. */
  tables?: boolean;
  /**
   * Side-by-side layout: the columnList/column block pair from
   * @blocknote/xl-multi-column, its "/" items and the edge-drop cursor.
   * Separate from richBlocks because guides need columns (screenshots side by
   * side) without tables/callouts. Enabling it on a surface is a one-way door
   * per document: buildSchema strips unregistered blocks on load, so a doc
   * authored with columns loses them if reopened on a surface without this.
   */
  columns?: boolean;
  /**
   * The component library (components/kinds.ts): cards, timeline, charts,
   * gallery, custom code. Same one-way door as columns: a document authored
   * with components loses them if reopened on a surface without this.
   */
  components?: boolean;
  /**
   * The task block's schema, so `document` surfaces keep the blocks they read.
   * Offering "/task" is separate: see DocEditorProps.taskBlock. Never gate this
   * on a feature flag, because a surface without it strips the block on load.
   */
  tasks?: boolean;
  /** Page-break block + slash item (full document surfaces only). */
  pageBreak?: boolean;
  /**
   * Signing field family + merge variables. Boolean here only gates the schema
   * (the nodes must be registered on EVERY surface that reads a signing body,
   * or they're stripped on load); mode/values/variables ride on DocEditor's
   * `signing` prop. The legacy structured form ({roles, variables, values}) is
   * accepted for compatibility and coerced to `true` by resolveFeatures.
   */
  signing?: boolean | Record<string, unknown>;
  /**
   * AI slash-menu items ("Ask AI…", "Continue writing", etc.).
   * Only available on the full document surface when an AI provider key is set
   * server-side. The route loader resolves this and passes it through
   * DocEditorProps.aiEnabled — features.ai is never checked client-side alone.
   */
  ai?: boolean;
}

export type EditorPresetName = "field" | "notes" | "agreement" | "guide" | "document" | "resource" | "slide" | "sow";

export const EDITOR_PRESETS: Record<EditorPresetName, Features> = {
  field: {}, // short structured input
  notes: { images: true }, // mentorship notes/templates, hiring notes
  agreement: { images: true, signing: true }, // signing document body
  guide: { mentions: true, images: true, files: true, pageBreak: true, columns: true }, // page-doc guides
  document: { mentions: true, images: true, files: true, richBlocks: true, pageBreak: true, columns: true, tasks: true }, // full document
  sow: { images: true, richBlocks: true, pageBreak: true, columns: true }, // partner statement of work, edited by Core and the partner
  slide: { mentions: true, images: true, tables: true }, // slide text boxes: formatting toolbar and mentions, no gutter
  resource: { mentions: true, images: true, files: true, richBlocks: true, pageBreak: true, columns: true, components: true }, // Resources pages + blog posts
};

export function resolveFeatures(input: EditorPresetName | Features | undefined): Features {
  if (input === undefined) return {};
  return typeof input === "string" ? EDITOR_PRESETS[input] : input;
}

/** Signing is structurally-typed for legacy compat; normalize to a boolean. */
export function hasSigning(features: Features): boolean {
  return Boolean(features.signing);
}
