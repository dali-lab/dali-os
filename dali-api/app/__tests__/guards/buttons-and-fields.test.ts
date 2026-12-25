import ts from "typescript";
import { describe, expect, it } from "vitest";
import { APP_CSS, contrast, over, rgb, token, type Mode } from "./lib/contrast";
import { appSourceFiles, parseAppFile, readAppFile } from "./lib/source";
import baseline from "./hand-made-buttons.baseline.json";

const GUIDE = "See STYLE_GUIDE.md section 8.";
const files = appSourceFiles();

type Tag = { name: string; attrs: Map<string, string> };

function tags(file: string): Tag[] {
  const out: Tag[] = [];
  const visit = (node: ts.Node) => {
    if (ts.isJsxOpeningElement(node) || ts.isJsxSelfClosingElement(node)) {
      const attrs = new Map<string, string>();
      for (const p of node.attributes.properties)
        if (ts.isJsxAttribute(p)) attrs.set(p.name.getText(), p.initializer?.getText() ?? "");
      out.push({ name: node.tagName.getText(), attrs });
    }
    ts.forEachChild(node, visit);
  };
  visit(parseAppFile(file));
  return out;
}

describe("buttons", () => {
  it("never use a retired button class", () => {
    const retired = /\bos-add-btn\b|\bos-edit-btn\b|\bos-btn-ghost\b|\bos-cta\b|\bactionBtn\(|\bquietBtn\b/;
    expect(files.filter((f) => retired.test(readAppFile(f))), GUIDE).toEqual([]);
    expect(APP_CSS).not.toMatch(retired);
  });

  it("say why they can't be used with disabledReason, not a title nobody can reach", () => {
    const offenders = files.filter((f) =>
      /\btitle=/.test(readAppFile(f)) &&
      tags(f).some((t) => /button$/i.test(t.name) && t.attrs.has("disabled") && /\bundefined\b/.test(t.attrs.get("title") ?? "")),
    );
    expect(offenders, GUIDE).toEqual(["components/ui/Segmented.tsx"]);
  });

  it("are not built by hand", () => {
    const found: Record<string, number> = {};
    for (const f of files.filter((f) => /<(?:button|Link|a)\b/.test(readAppFile(f)))) {
      const n = tags(f).filter((t) => {
        const cls = t.attrs.get("className") ?? "";
        return (
          ["button", "Link", "a"].includes(t.name) &&
          cls.startsWith('"') &&
          /(?<![\w:-])px-/.test(cls) &&
          (/(?<![\w:-])border(?![\w-])/.test(cls) || /(?<![\w:-])bg-(?:os-accent|os-container|muted)(?![\w/-])/.test(cls))
        );
      }).length;
      if (n) found[f] = n;
    }
    const allowed: Record<string, number> = baseline;
    const added = Object.entries(found).filter(([f, n]) => n > (allowed[f] ?? 0));
    expect(added, `Use Button or buttonClasses. ${GUIDE}`).toEqual([]);
    const stale = Object.entries(allowed).filter(([f, n]) => n > (found[f] ?? 0));
    expect(stale, "Lower or remove these in hand-made-buttons.baseline.json.").toEqual([]);
  }, 30_000);

  it("keep the button's own centring", () => {
    const found = files.filter((f) => /buttonClasses\([^)]*["\s](?:inline-)?block["\s]/.test(readAppFile(f)));
    expect(found, `Leave block and inline-block off a button: they move its label to the top. ${GUIDE}`).toEqual([]);
  });

  it("fill red only to confirm, in a dialog", () => {
    const CONFIRMS = [
      "booking/components/DeleteLinkDialog.tsx",
      "components/infra/ConsoleDialogs.tsx",
      "hiring/components/lead-cycle/AddApplicantModal.tsx",
      "hiring/components/lead-cycle/LeadCycleModals.tsx",
      "hiring/routes/waitlists.tsx",
      "partners/components/application/RejectForm.tsx",
    ];
    const users = files.filter((f) => /variant="destructive"|buttonClasses\("destructive"/.test(readAppFile(f)));
    expect(users, `Use variant="secondary" tone="danger". ${GUIDE}`).toEqual(CONFIRMS);
  });

  it.each(["light", "dark"] as Mode[])("read clearly on the page and a card in %s", (mode) => {
    const ink: [number, number, number] = mode === "light" ? [19, 41, 58] : [255, 255, 255];
    for (const ground of ["os-bg", "os-card", "os-raised"]) {
      const fill = over(ink, mode === "light" ? 0.14 : 0.15, token(ground, mode));
      expect(contrast(token("os-fg", mode), fill), ground).toBeGreaterThanOrEqual(4.5);
      if (ground === "os-raised") continue;
      const rest = over(ink, mode === "light" ? 0.08 : 0.09, token(ground, mode));
      expect(contrast(token("os-danger", mode), rest), `danger on ${ground}`).toBeGreaterThanOrEqual(4.5);
    }
    expect(contrast(rgb("#ffffff"), token("os-danger-fill", "dark"))).toBeGreaterThanOrEqual(4.5);
  });
});

describe("fields", () => {
  it("own their look: a caller passes layout classes only", () => {
    const LOOK = /(?<![\w:-])(?:border|bg-|rounded|px-|py-|h-\d|text-(?:xs|sm|\[))/;
    const offenders = files
      .filter((f) => !f.startsWith("components/ui/") && /<(?:Select|MultiSelect|DateField)\b/.test(readAppFile(f)))
      .flatMap((f) =>
        tags(f)
          .filter((t) => ["Select", "MultiSelect", "DateField"].includes(t.name) && !t.attrs.has("bare"))
          .filter((t) => LOOK.test((t.attrs.get("buttonClassName") ?? "").replace(/^\{ITEM_CONTROL_CLASS.*|^\{cn\(ITEM_CONTROL_CLASS.*/, "")))
          .map((t) => `${f} ${t.attrs.get("buttonClassName")}`),
      );
    expect(offenders, `Drop the look, or pass bare for a chip. ${GUIDE}`).toEqual([]);
  });

  it("draw focus in the focus color, never the section color", () => {
    const start = APP_CSS.indexOf("/* Every field (ui/field-styles.ts)");
    const fields = APP_CSS.slice(start, APP_CSS.indexOf(".os-input--guest", start));
    expect(fields).toContain("0 0 0 3px color-mix(in srgb, var(--color-os-focus) 25%, transparent)");
    expect(fields).not.toContain("os-accent");
  });

  it("are not dressed by the form around them", () => {
    expect(APP_CSS).not.toMatch(/\.os-form (?:input|select|textarea|button)/);
  });
});
