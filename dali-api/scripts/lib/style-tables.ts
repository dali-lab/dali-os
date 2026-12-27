import { AREA_TONES } from "../../app/lib/nav-areas";

type Mode = "light" | "dark";
type Rgb = [number, number, number];

const COLORS: [string, string][] = [
  ["os-bg", "The page, and nothing else"],
  ["os-nav", "The sidebar"],
  ["os-card", "Cards"],
  ["os-raised", "Menus, dialogs, panels, and items inside a card"],
  ["os-field", "Fields"],
  ["os-well", "The switch box, code blocks and other insets"],
  ["os-switch-thumb", "The picked option in a switch"],
  ["os-container", "Lines, and grey fills"],
  ["os-container-hi", "Stronger lines"],
  ["os-field-edge", "The edge of a field"],
  ["os-fg", "Text"],
  ["os-grey", "Secondary text, labels, icons"],
  ["os-muted", "Hints, counts, placeholders"],
  ["os-focus", "Focus, the same blue in every section"],
  ["os-green", "Success text"],
  ["os-amber", "Warning text"],
  ["os-red", "Error text"],
  ["os-danger", "The label of a button that removes or rejects"],
  ["os-danger-fill", "The confirm button in a destructive dialog"],
  ["os-band", "The project band"],
  ["os-dot-unset", "Status dot: not started"],
  ["os-dot-queued", "Status dot: waiting its turn"],
  ["os-dot-active", "Status dot: in progress"],
  ["os-dot-waiting", "Status dot: in review"],
  ["os-dot-done", "Status dot: done"],
  ["os-dot-stopped", "Status dot: rejected or cancelled"],
];

/** Tokens a semantic utility already names. Components write the utility. */
const CLASSES: Record<string, string> = {
  "os-bg": "bg-background",
  "os-card": "bg-card",
  "os-raised": "bg-popover",
  "os-container": "border-border, bg-muted",
  "os-fg": "text-foreground",
  "os-grey": "text-muted-foreground",
  "os-focus": "ring-ring",
  "os-red": "text-destructive",
};
const classFor = (token: string) =>
  (CLASSES[token] ?? "").split(", ").map((c) => (c ? `\`${c}\`` : "")).join(", ");

const TEXT = ["os-fg", "os-grey", "os-muted", "os-green", "os-amber", "os-red"];
const GROUNDS = ["os-bg", "os-nav", "os-card", "os-raised", "os-well"];

export function readColor(css: string, name: string, mode: Mode): string {
  const dark = css.slice(css.indexOf("@theme {"), css.indexOf("html.dark,"));
  const light = css.slice(css.indexOf("html.light .os-shell,\n.light {"));
  const hex = new RegExp(`--color-${name}:\\s*(#[0-9a-fA-F]{6})`);
  const value = (mode === "light" && light.match(hex)?.[1]) || dark.match(hex)?.[1];
  if (!value) throw new Error(`--color-${name} has no hex in app.css`);
  return value.toLowerCase();
}

const rgb = (hex: string) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16)) as Rgb;
function luminance(color: Rgb) {
  const [r, g, b] = color.map((v) => (v / 255 <= 0.03928 ? v / 255 / 12.92 : ((v / 255 + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}
export function contrastRatio(a: string, b: string) {
  const [hi, lo] = [luminance(rgb(a)), luminance(rgb(b))].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
}

const table = (head: string[], rows: string[][]) =>
  [head, head.map(() => "---"), ...rows].map((cells) => `| ${cells.join(" | ")} |`).join("\n");

/** The generated part of STYLE_GUIDE.md, from the values in app.css and AREA_TONES. */
export function styleTables(css: string): string {
  const colors = COLORS.map(([name, use]) => [
    `\`${name}\``,
    classFor(name),
    `\`${readColor(css, name, "light")}\``,
    `\`${readColor(css, name, "dark")}\``,
    use,
  ]);
  const ratios = TEXT.map((text) => [
    `\`${text}\``,
    ...GROUNDS.map((ground) =>
      (["light", "dark"] as const)
        .map((mode) => contrastRatio(readColor(css, text, mode), readColor(css, ground, mode)).toFixed(1))
        .join(" / "),
    ),
  ]);
  const areas = Object.entries(AREA_TONES).map(([area, tone]) => [area, `\`${tone.tint.toLowerCase()}\``, `\`${tone.ink.toLowerCase()}\``]);
  return [
    "### Colors",
    table(["Token", "Semantic class", "Light", "Dark", "Use"], colors),
    "### Text contrast",
    "Light / dark. Text needs 4.5. Don't put small green text on `os-well`, or small red text on `os-raised`.",
    table(["Text", ...GROUNDS.map((g) => `\`${g}\``)], ratios),
    "### Section colors",
    table(["Section", "Tint", "Ink"], areas),
  ].join("\n\n");
}

const START = "<!-- generated: npm run docs:style -->";
const END = "<!-- /generated -->";

export function withStyleTables(guide: string, css: string): string {
  const [from, to] = [guide.indexOf(START), guide.indexOf(END)];
  if (from < 0 || to < from) throw new Error("STYLE_GUIDE.md has lost its generated markers");
  return `${guide.slice(0, from + START.length)}\n\n${styleTables(css)}\n\n${guide.slice(to)}`;
}
