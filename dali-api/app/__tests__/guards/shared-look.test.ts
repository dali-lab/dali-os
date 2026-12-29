import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { AREA_TONES } from "~/lib/nav-areas";
import { APP_CSS, contrast, over, rgb, token, type Mode } from "./lib/contrast";
import { elementsOf } from "./lib/elements";
import { APP_ROOT, appSourceFiles, parseAppFile, readAppFile } from "./lib/source";

const files = appSourceFiles();
const MODES: Mode[] = ["light", "dark"];
const using = (re: RegExp) => files.filter((f) => re.test(readAppFile(f)));

describe("quiet text", () => {
  it("is the darker grey on a filled chip or row", () => {
    const offenders = files.filter((f) =>
      (readAppFile(f).match(/"[^"\n]*"/g) ?? []).some((s) => /(?<![\w:/-])bg-muted(?![\w/-])/.test(s) && /(?<![\w:/-])text-os-muted(?![\w/-])/.test(s)),
    );
    expect(offenders, "Use text-muted-foreground on bg-muted.").toEqual([]);
    for (const mode of MODES) expect(contrast(token("os-grey", mode), token("os-container", mode)), mode).toBeGreaterThanOrEqual(4.5);
  });

  it("is not written in brand coral", () => {
    expect(using(/(?<![\w-])text-accent-coral(?![\w/-])/), "Use text-os-accent-ink.").toEqual(["education/routes/certificates.$certificateId.tsx"]);
  });
});

describe("the sidebar wordmark", () => {
  it.each(Object.keys(AREA_TONES))("reads at 4.5:1 in %s", (area) => {
    expect(contrast(rgb(AREA_TONES[area].ink), token("os-nav", "light"))).toBeGreaterThanOrEqual(4.5);
    expect(contrast(rgb(AREA_TONES[area].tint), token("os-nav", "dark"))).toBeGreaterThanOrEqual(4.5);
  });
});

describe("icons", () => {
  it("keep a filled icon free of the shared outline", () => {
    const rule = APP_CSS.match(/svg\[viewBox="0 0 24 24"\]\[stroke="currentColor"\]:not\([^)]*\)[^{]*\{/)![0];
    expect(rule.match(/:not\(\[stroke-width="0"\]/g)).toHaveLength(2);
  });
});

describe("icon buttons", () => {
  it("get their look from ui/IconButton", () => {
    expect(using(/os-icon-btn/), "Use IconButton, IconLink or iconButtonClass.").toEqual(["components/ui/IconButton.tsx"]);
  });

  it("draw focus in the focus color", () => {
    expect(APP_CSS).toMatch(/\.os-icon-btn:focus-visible \{\s*outline: 2px solid var\(--color-os-focus\);/);
  });
});

describe("buttons", () => {

  it("say they are working on these actions", () => {
    const FIXED = [
      "activities/mechanics/scavenger-hunt.tsx",
      "components/ClassNotificationActions.tsx",
      "components/settings/WalletSettingsBlock.tsx",
      "education/components/CourseHub.tsx",
      "forms/components/FormSettings.tsx",
      "hiring/components/cycle-setup/ChallengeLine.tsx",
      "hiring/components/InternalCyclePortalView.tsx",
    ];
    const raw = FIXED.flatMap((f) => elementsOf(parseAppFile(f))).filter((e) => e.name === "button" && /busy|pending|submitting|revoking|state !== "idle"/i.test(e.attr("disabled") ?? "")).map((e) => e.file);
    expect(raw, "Use Button with pending.").toEqual([]);
  });

  it("ring a pressed grey button", () => {
    expect(APP_CSS).toMatch(/\.dali-btn\[aria-pressed="true"\] \{\s*box-shadow: inset 0 0 0 1px var\(--color-os-grey\);/);
    for (const mode of MODES) expect(contrast(token("os-grey", mode), token("os-card", mode)), mode).toBeGreaterThanOrEqual(3);
  });

  it.each(MODES)("keep a red label readable under the pointer in %s", (mode) => {
    const share = Number(APP_CSS.match(/\.dali-btn--danger:not\(:disabled\):hover \{\s*background: color-mix\(in srgb, var\(--color-os-danger\) (\d+)%/)![1]) / 100;
    for (const ground of ["os-bg", "os-card", "os-raised"]) {
      const danger = token("os-danger", mode);
      expect(contrast(danger, over(danger, share, token(ground, mode))), ground).toBeGreaterThanOrEqual(4.5);
    }
  });
});

describe("control heights", () => {
  it("are one token", () => {
    expect(APP_CSS).toMatch(/--spacing-control: 32px;/);
  });
});

describe("fields", () => {
  it("hold typed text at the regular weight", () => {
    expect(APP_CSS).toMatch(/\.os-input--(?:field|quiet)[^{]*\{[^}]*font-weight: 400;/);
  });

  it("look like a well with no edge when nobody can change them", () => {
    const rule = APP_CSS.match(/\.os-input--field:is\(input, textarea\):read-only \{([^}]*)\}/)![1];
    expect(rule).toContain("border-color: transparent;");
    expect(rule).toContain("background-color: var(--color-os-well);");
    for (const mode of MODES) expect(contrast(token("os-grey", mode), token("os-well", mode)), mode).toBeGreaterThanOrEqual(4.5);
  });
});

describe("booking days", () => {
  it("keep the picked day's fill under the pointer", () => {
    const hovers = APP_CSS.match(/\.guest-day[^\s{]*:hover/g)!;
    expect(hovers.every((s) => s.includes(":not(.guest-day--picked)"))).toBe(true);
  });
});

describe("menus", () => {
  it("draw the line above a red row after a plain row and after a submenu", () => {
    const rows = APP_CSS.match(/^.*\+ \.os-menu-danger:not\(.*$/gm)!;
    expect(rows).toHaveLength(2);
    for (const row of rows) expect(row).toContain(':is([role^="menuitem"], :has(> [aria-haspopup="menu"]))');
  });
});

describe("document text", () => {
  it("only sets or reads BlockNote variables that BlockNote still has", () => {
    const names = (css: string) => new Set(css.match(/--bn-[a-z0-9-]+/g));
    const theirs = names(readFileSync(join(APP_ROOT, "../node_modules/@blocknote/shadcn/dist/style.css"), "utf8"));
    const ours = ["components/doc/theme.css", "components/slides/collab/slide-editor.css"].flatMap((file) => [
      ...names(readFileSync(join(APP_ROOT, file), "utf8")),
    ]);
    expect(ours.length).toBeGreaterThan(10);
    expect(ours.filter((name) => !theirs.has(name))).toEqual([]);
  });

  it("takes the page's font over BlockNote's own Inter", () => {
    const theme = readFileSync(join(APP_ROOT, "components/doc/theme.css"), "utf8");
    expect(theme).toMatch(/\.dali-doc \.bn-default-styles[^{]*\{\s*font-family: var\(--bn-font-family-default\);/);
    expect(theme).toMatch(/\.doc-canvas--serif \.bn-root[^{]*\{\s*--bn-font-family-default: var\(--doc-font\);/);
  });
});

describe("cards that hold buttons", () => {
  it("are groups on a board, not buttons", () => {
    expect(readAppFile("components/board/KanbanBoard.tsx").match(/attributes: \{ role: "group" \}/g)).toHaveLength(2);
    expect(readAppFile("projects/components/MemberCard.tsx")).not.toContain('role="button"');
  });
});
