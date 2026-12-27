import { describe, expect, it } from "vitest";
import { appSourceFiles, readAppFile } from "./lib/source";

const GUIDE = "See The shell in STYLE_GUIDE.md section 8.";
const files = appSourceFiles();
const matching = (pattern: RegExp) => files.filter((f) => pattern.test(readAppFile(f)));

describe("the page menu", () => {
  it("is the only thing called More actions", () => {
    expect(matching(/["']More actions["']/), GUIDE).toEqual(["components/shell/OverflowMenu.tsx"]);
  });

  it("is the shared one, never drawn by a page", () => {
    expect(matching(/<OverflowMenu\b/), GUIDE).toEqual(["components/shell/PageBar.tsx", "components/side-panel/PanelFrame.tsx"]);
  });

  it("gets Copy link in every shell", () => {
    const shells = matching(/<PageBar\b(?!\w)/);
    expect(shells.length).toBeGreaterThan(1);
    expect(shells.filter((f) => !/<PageBar\b(?!\w)[\s\S]*?onCopyLink=[\s\S]*?\/>/.test(readAppFile(f))), GUIDE).toEqual([]);
  });
});

const PANEL_HEADERS = ["ask/components/AskPanel.tsx"];

describe("the page bar", () => {
  it("holds no work buttons, except an editor's Preview and Publish", () => {
    const withButtons = files.filter((f) => !PANEL_HEADERS.includes(f) && f !== "components/shell/EditorBar.tsx" &&
      (readAppFile(f).match(/<PageBarPortal slot="actions">[\s\S]*?<\/PageBarPortal>/g) ?? []).some((bar) => /<Button\b|buttonClasses\(/.test(bar)),
    );
    expect(withButtons, GUIDE).toEqual([]);
  });
});
