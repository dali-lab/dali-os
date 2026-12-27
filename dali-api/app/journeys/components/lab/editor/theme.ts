import { EditorView } from "@codemirror/view";
import { syntaxHighlighting } from "@codemirror/language";
import { tagHighlighter, tags as t } from "@lezer/highlight";

export const CODE_COLORS = [
  "keyword",
  "control",
  "function",
  "variable",
  "parameter",
  "type",
  "constant",
  "number",
  "string",
  "comment",
  "bracket-1",
  "bracket-2",
  "bracket-3",
] as const;

export const codeClass = (color: (typeof CODE_COLORS)[number]) => `code-${color}`;

// In stylesheets and JSON a property is the thing being set; in JavaScript it stays plain.
const PROPERTY_TOPS = new Set(["StyleSheet", "Styles", "JsonText"]);
const isPropertyLanguage = (top: { name: string }) => PROPERTY_TOPS.has(top.name);

const shared = [
  { tag: [t.comment], class: codeClass("comment") },
  { tag: [t.string, t.special(t.string), t.attributeValue, t.monospace], class: codeClass("string") },
  { tag: [t.number, t.unit], class: codeClass("number") },
  { tag: [t.bool, t.null, t.atom, t.self, t.color, t.character], class: codeClass("constant") },
  { tag: [t.keyword, t.definitionKeyword, t.operatorKeyword, t.modifier, t.heading], class: codeClass("keyword") },
  { tag: [t.controlKeyword, t.moduleKeyword], class: codeClass("control") },
  { tag: [t.function(t.variableName), t.function(t.definition(t.variableName)), t.function(t.propertyName), t.function(t.definition(t.propertyName))], class: codeClass("function") },
  { tag: [t.tagName, t.typeName], class: codeClass("type") },
  { tag: [t.variableName, t.definition(t.variableName), t.link, t.url], class: codeClass("variable") },
];

const highlighters = [
  tagHighlighter(
    [
      ...shared,
      { tag: [t.className, t.definition(t.className)], class: codeClass("type") },
      { tag: [t.attributeName, t.regexp, t.escape], class: codeClass("parameter") },
      { tag: t.function(t.punctuation), class: codeClass("keyword") },
    ],
    { scope: (top) => !isPropertyLanguage(top) },
  ),
  tagHighlighter(
    [
      ...shared,
      { tag: [t.propertyName, t.definition(t.propertyName)], class: codeClass("variable") },
      { tag: [t.className, t.labelName, t.constant(t.className)], class: codeClass("parameter") },
    ],
    { scope: isPropertyLanguage },
  ),
];

const FIELD = { backgroundColor: "var(--color-os-well)", color: "var(--color-foreground)", border: "1px solid var(--color-os-container)", borderRadius: "6px" };
const FOCUS = { outline: "2px solid var(--os-accent-ink, var(--color-os-accent))", outlineOffset: "1px" };

const editorTheme = EditorView.theme({
  "&": { height: "100%", fontSize: "13px", color: "var(--color-foreground)", backgroundColor: "var(--color-os-well)" },
  "&.cm-focused": { outline: "none" },
  ".cm-scroller": { fontFamily: "var(--font-mono)", lineHeight: "24px" },
  ".cm-content": { padding: "12px 0 160px", caretColor: "var(--color-foreground)" },
  ".cm-line": { padding: "0 32px 0 4px" },
  ".cm-cursor, .cm-dropCursor": { borderLeftColor: "var(--color-foreground)", borderLeftWidth: "2px" },
  "&.cm-focused > .cm-scroller > .cm-selectionLayer .cm-selectionBackground, .cm-selectionBackground, .cm-content ::selection": {
    backgroundColor: "color-mix(in srgb, var(--color-os-accent) 40%, transparent)",
  },
  ".cm-activeLine": { backgroundColor: "var(--color-os-hover)" },
  ".cm-gutters": { backgroundColor: "var(--color-os-well)", color: "var(--color-os-muted)", border: "none" },
  ".cm-activeLineGutter": { backgroundColor: "transparent", color: "var(--color-foreground)" },
  ".cm-lineNumbers .cm-gutterElement": { padding: "0 4px 0 16px", minWidth: "40px" },
  ".cm-foldGutter .cm-gutterElement": { width: "18px", textAlign: "center", cursor: "pointer" },
  ".cm-foldPlaceholder": { backgroundColor: "var(--color-os-container)", color: "var(--color-foreground)", border: "none", padding: "0 6px" },
  "&.cm-focused .cm-matchingBracket": { backgroundColor: "var(--color-os-hover-strong)", outline: "1px solid var(--color-os-container-hi)" },
  "&.cm-focused .cm-nonmatchingBracket": { backgroundColor: "transparent", outline: "1px solid var(--color-os-red)" },
  ".cm-selectionMatch": { backgroundColor: "var(--color-os-hover-strong)" },
  ".cm-searchMatch": { backgroundColor: "color-mix(in srgb, var(--color-os-amber) 30%, transparent)" },
  ".cm-searchMatch-selected": { backgroundColor: "color-mix(in srgb, var(--color-os-amber) 55%, transparent)" },
  ".cm-indent-guides": {
    backgroundImage: "repeating-linear-gradient(to right, var(--color-os-container) 0 1px, transparent 1px 2ch)",
    backgroundOrigin: "content-box",
    backgroundRepeat: "no-repeat",
    backgroundSize: "calc(var(--guides) * 2ch) 100%",
  },
  ".cm-lintRange": { backgroundImage: "none", paddingBottom: "0", textDecoration: "underline wavy 1px", textUnderlineOffset: "4px" },
  ".cm-lintRange-error": { textDecorationColor: "var(--color-os-red)" },
  ".cm-lintRange-warning": { textDecorationColor: "var(--color-os-amber)" },
  ".cm-lintRange-active": { backgroundColor: "var(--color-os-hover-strong)" },
  ".cm-tooltip": {
    backgroundColor: "var(--color-os-card)",
    color: "var(--color-foreground)",
    border: "1px solid var(--color-os-container)",
    borderRadius: "8px",
    boxShadow: "0 16px 40px var(--color-os-shadow)",
    overflow: "hidden",
  },
  ".cm-diagnostic": { padding: "6px 12px", border: "none", fontFamily: "var(--font-os, inherit)", fontSize: "12px" },
  ".cm-tooltip.cm-tooltip-autocomplete > ul": { fontFamily: "var(--font-mono)", maxHeight: "240px", padding: "4px" },
  ".cm-tooltip.cm-tooltip-autocomplete > ul > li": { padding: "2px 8px", borderRadius: "4px", lineHeight: "20px" },
  ".cm-tooltip.cm-tooltip-autocomplete > ul > li[aria-selected]": { backgroundColor: "var(--color-os-accent)", color: "var(--color-os-on-accent)" },
  ".cm-completionMatchedText": { textDecoration: "none", fontWeight: "700" },
  ".cm-completionDetail": { fontStyle: "normal", opacity: "0.7", marginLeft: "12px" },
  ".cm-panels": { backgroundColor: "var(--color-os-bg)", color: "var(--color-foreground)" },
  ".cm-panels.cm-panels-top": { borderBottom: "1px solid var(--color-os-container)" },
  ".cm-panel.cm-search": { padding: "8px 32px 8px 12px", fontSize: "12px" },
  ".cm-panel.cm-search label": { fontSize: "12px" },
  ".cm-panel.cm-search input[type=checkbox]": { accentColor: "var(--color-os-accent)", verticalAlign: "middle" },
  ".cm-panel.cm-search [name=close]": { color: "var(--color-os-grey)", fontSize: "18px", right: "8px", top: "4px" },
  ".cm-textfield": { ...FIELD, padding: "4px 8px", fontSize: "12px" },
  ".cm-button": { ...FIELD, backgroundImage: "none", padding: "4px 10px", fontSize: "12px" },
  ".cm-button:hover": { backgroundColor: "var(--color-os-card-hover)" },
  ".cm-button:active": { backgroundImage: "none" },
  ".cm-textfield:focus-visible, .cm-button:focus-visible": FOCUS,
  ...Object.fromEntries(CODE_COLORS.map((c) => [`.${codeClass(c)}`, { color: `var(--os-code-${c})` }])),
});

export const labEditorTheme = [editorTheme, ...highlighters.map((h) => syntaxHighlighting(h))];
