import { describe, expect, it, vi } from "vitest";
import { groupPageMenu, pageCommands, type PageMenuItems } from "../page-menu";

const run = vi.fn();
const items: PageMenuItems = [
  { group: "end", key: "delete", label: "Delete", destructive: true, safety: "asks", onSelect: run },
  false,
  { group: "contents", key: "download", label: "Download", rows: [{ key: "pdf", label: "PDF", onSelect: run }, { key: "word", label: "Word", disabled: true, onSelect: run }] },
  { group: "contents", key: "find", label: "Find and replace", shortcut: "F", onSelect: run },
  { group: "contents", key: "import", label: "Import", disabled: true, rows: [{ key: "md", label: "Markdown", onSelect: run }] },
  { group: "overflow", key: "view", label: "Partner view", to: "/p" },
];

describe("groupPageMenu", () => {
  it("orders groups, keeps rows as given within one, and drops empty groups and rows", () => {
    expect(groupPageMenu(items).map((g) => g.map((i) => i.key))).toEqual([["view"], ["download", "find", "import"], ["delete"]]);
  });
});

describe("pageCommands", () => {
  const commands = pageCommands(items);

  it("puts Settings last in its group, whoever added it first", () => {
    const row = (key: string) => ({ group: "contents" as const, key, label: key, onSelect: run });
    expect(groupPageMenu([row("settings"), row("sort"), row("export")])[0].map((r) => r.key)).toEqual(["sort", "export", "settings"]);
  });

  it("flattens submenus under their name and leaves out greyed-out rows", () => {
    expect(commands.map((c) => c.label)).toEqual(["Partner view", "Download › PDF", "Find and replace", "Delete"]);
    expect(commands.map((c) => c.nested)).toEqual([false, true, false, false]);
  });

  it("keeps the link, shortcut and destructive mark", () => {
    expect(commands[0]).toMatchObject({ to: "/p" });
    expect(commands[2].shortcut).toBe("F");
    expect(commands[3].destructive).toBe(true);
  });
});
