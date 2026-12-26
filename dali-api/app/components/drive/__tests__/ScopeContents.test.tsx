import { readFileSync } from "node:fs";
import { describe, expect, it, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { DndContext } from "@dnd-kit/core";
import { ScopeContents } from "~/components/drive/ScopeContents";
import { SearchResults } from "~/components/drive/SearchResults";
import { searchAll } from "~/components/drive/browser-items";
import { BesideContext } from "~/components/drive/beside";
import { SpacesLayoutContext } from "~/components/drive/spaces/spaces-layout";
import type { DriveTreeScope } from "~/drive/lib/drive-scopes.server";
import type { DriveItem } from "~/drive/lib/drive.server";

const at = new Date("2026-01-01T00:00:00Z");
const folder = (id: string, itemCount?: number): DriveItem => ({
  type: "folder", id, title: `Folder ${id}`, parentFolderId: null, iconEmoji: null, updatedAt: at, href: `/documents/${id}`, itemCount,
});
const doc = (id: string): DriveItem => ({
  type: "doc", id, title: `Doc ${id}`, parentFolderId: null, iconEmoji: null, updatedAt: at, href: `/documents/${id}`,
});

const scope: DriveTreeScope = { id: "lab", label: "Lab-wide", iconEmoji: null, items: [] };
const actions = { onRename: vi.fn(), onRequestMove: vi.fn(), onDelete: vi.fn() };
const handlers = { onClick: vi.fn(), onDoubleClick: vi.fn(), onContext: vi.fn(), onOpen: vi.fn() };

function render(listing: DriveItem[], opts: { atScopeTop: boolean; viewMode?: "list" | "grid"; spaces?: boolean }) {
  return renderToStaticMarkup(
    <SpacesLayoutContext.Provider value={opts.spaces ?? false}>
    <DndContext>
      <ScopeContents
        scope={scope}
        atScopeTop={opts.atScopeTop}
        listing={listing}
        viewMode={opts.viewMode ?? "list"}
        sort={{ key: "name", dir: "asc" }}
        onToggleSort={vi.fn()}
        selected={new Set()}
        focusId={null}
        handlers={handlers}
        actions={actions}
        dragging={false}
      />
    </DndContext>
    </SpacesLayoutContext.Provider>,
  );
}

describe("ScopeContents folder band", () => {
  const listing = [folder("f1", 12), folder("f2", 0), doc("d1")];

  it("lays folders out as cards above the files at a space's top level", () => {
    const out = render(listing, { atScopeTop: true });
    expect(out).toContain('data-testid="drive-folder-band"');
    expect(out).toContain('data-testid="drive-item-folder-f1"');
    expect(out).not.toContain("12 items");
    expect(out).not.toContain(">Empty<");
    expect(out.match(/data-testid="item-modified"/g)).toHaveLength(2);
    expect(out.indexOf("drive-folder-band")).toBeLessThan(out.indexOf("drive-item-doc-d1"));
    expect(out).toContain(">Files<");
  });

  it("renders each folder once, as a card and not also as a row", () => {
    const out = render(listing, { atScopeTop: true });
    expect(out.match(/data-testid="drive-item-folder-f1"/g)).toHaveLength(1);
  });

  it("keeps the same band in grid view", () => {
    const out = render(listing, { atScopeTop: true, viewMode: "grid" });
    expect(out).toContain('data-testid="drive-folder-band"');
    expect(out).toContain('data-testid="drive-item-doc-d1"');
  });

  it("keeps folders as ordinary rows inside a folder", () => {
    const out = render(listing, { atScopeTop: false });
    expect(out).not.toContain("drive-folder-band");
    expect(out).not.toContain(">Files<");
    expect(out).toContain('data-testid="drive-item-folder-f1"');
    expect(out).toContain('data-testid="drive-sort-name"');
  });

  it("drops the Files heading and header when there are only folders", () => {
    const out = render([folder("f1", 1)], { atScopeTop: true });
    expect(out).toContain("drive-folder-band");
    expect(out).not.toContain(">Files<");
    expect(out).not.toContain("drive-sort-name");
  });

  it("needs no band when there are no folders", () => {
    const out = render([doc("d1")], { atScopeTop: true });
    expect(out).not.toContain("drive-folder-band");
    expect(out).not.toContain(">Files<");
    expect(out).toContain("drive-sort-name");
  });

  it.each(["list", "grid"] as const)("gives every row, tile and band card an id to find it by, and no checkbox, in %s view", (viewMode) => {
    const out = render(listing, { atScopeTop: true, viewMode });
    for (const id of ["f1", "f2", "d1"]) expect(out).toContain(`data-item-id="${id}"`);
    expect(out).not.toContain("<input");
  });

  it("shows when a folder last changed under its name in grid tiles, not its item count", () => {
    const out = render([folder("f1", 3)], { atScopeTop: false, viewMode: "grid" });
    expect(out).toContain('data-testid="item-modified"');
    expect(out).not.toContain("3 items");
  });
});

describe("ScopeContents empty folder", () => {
  it.each(["list", "grid"] as const)("pictures an empty folder with the drop hint in %s view", (viewMode) => {
    const out = render([], { atScopeTop: false, viewMode });
    expect(out).toContain('data-empty-state-art="folder-upload"');
    expect(out).toContain("This folder is empty");
    expect(out).toContain("Files dropped here upload to this folder.");
    expect(out).toContain('<span class="hidden touch:inline">Files you add here show up in this folder.</span>');
    expect(out).toContain('<span class="touch:hidden">Files dropped here upload to this folder.</span>');
  });

  it("keeps the shared space to plain text", () => {
    const out = renderToStaticMarkup(
      <DndContext>
        <ScopeContents
          scope={{ ...scope, id: "shared" }}
          atScopeTop
          listing={[]}
          viewMode="list"
          sort={{ key: "name", dir: "asc" }}
          onToggleSort={vi.fn()}
          selected={new Set()}
          focusId={null}
          handlers={handlers}
          actions={actions}
          dragging={false}
        />
      </DndContext>,
    );
    expect(out).toContain("Documents shared with you by name appear here.");
    expect(out).not.toContain("data-empty-state-art");
  });
});

describe("SearchResults location column", () => {
  const scopes: DriveTreeScope[] = [
    { id: "lab", label: "Lab-wide", iconEmoji: null, items: [folder("f1"), { ...doc("d1"), parentFolderId: "f1" }] },
  ];

  it("shows where each hit lives, with a Location header", () => {
    const hits = searchAll(scopes, "doc", "all");
    const out = renderToStaticMarkup(
      <SearchResults
        hits={hits}
        selected={new Set()}
        focusId={null}
        handlers={handlers}
        onOpenLocation={vi.fn()}
        getScopeActions={() => actions}
      />,
    );
    expect(out).toContain(">Location<");
    expect(out).toContain('data-testid="drive-search-hit-d1"');
    expect(out).not.toContain('title="Lab-wide');
    expect(out.match(/data-testid="drive-location-crumb"/g)).toHaveLength(2);
  });

  it("gives each hit an id to find it by, and no checkbox", () => {
    const hits = searchAll(scopes, "doc", "all");
    const out = renderToStaticMarkup(
      <SearchResults
        hits={hits}
        selected={new Set()}
        focusId={null}
        handlers={handlers}
        onOpenLocation={vi.fn()}
        getScopeActions={() => actions}
      />,
    );
    expect(out).toContain('data-item-id="d1"');
    expect(out).not.toContain("<input");
  });
});

describe("ScopeContents on touch and narrow screens", () => {
  const classOf = (out: string, testid: string) => {
    const m = out.match(new RegExp(`data-testid="${testid}"[^>]*class="([^"]*)"`)) ?? out.match(new RegExp(`class="([^"]*)"[^>]*data-testid="${testid}"`));
    return m?.[1] ?? "";
  };

  it.each(["list", "grid"] as const)("lets a swipe on a %s row, tile or folder card scroll the page while drag still starts on a long press", (viewMode) => {
    const out = render([folder("f1"), doc("d1")], { atScopeTop: true, viewMode });
    expect(out).not.toContain("dnd-touch-handle");
    for (const id of ["drive-item-folder-f1", "drive-item-doc-d1"]) expect(classOf(out, id)).toContain("touch-manipulation");
  });

  it("shows the row actions button on touch with a 40px target", () => {
    const out = render([doc("d1")], { atScopeTop: false });
    const cls = classOf(out, "drive-item-actions-d1");
    expect(cls).toContain("group-hover:opacity-100");
    expect(cls).toContain("touch:opacity-100");
    expect(cls).toContain("os-icon-btn");
    expect(readFileSync("app/app.css", "utf8")).toMatch(/@media \(hover: none\) \{\s*\.os-icon-btn \{\s*min-width: 40px;\s*min-height: 40px;/);
  });

  it("shows Open to the side on touch tablets and leaves it to the menu on phones", () => {
    const out = renderToStaticMarkup(
      <BesideContext.Provider value={{ open: vi.fn(), activeId: null }}>
        <DndContext>
          <ScopeContents
            scope={scope}
            atScopeTop={false}
            listing={[doc("d1")]}
            viewMode="list"
            sort={{ key: "name", dir: "asc" }}
            onToggleSort={vi.fn()}
            selected={new Set()}
            focusId={null}
            handlers={handlers}
            actions={actions}
            dragging={false}
          />
        </DndContext>
      </BesideContext.Provider>,
    );
    const cls = classOf(out, "drive-item-beside-d1");
    expect(cls).toContain("touch:opacity-100");
    expect(cls).toContain("max-md:touch:hidden");
  });

  it("sizes its columns to the listing's own width, so a narrow pane keeps the name column", () => {
    const out = render([doc("d1")], { atScopeTop: false });
    expect(classOf(out, "drive-listing").split(" ")).toContain("@container");
    const header = classOf(out, "drive-list-header");
    const rowCls = classOf(out, "drive-item-doc-d1");
    for (const cls of [header, rowCls]) {
      expect(cls).toContain("grid-cols-[minmax(0,1fr)_2.75rem]");
      expect(cls).toContain("@lg:grid-cols-[minmax(0,1fr)_9rem_5rem_3.75rem]");
      expect(cls).not.toMatch(/(^|\s)md:grid-cols/);
    }
    expect(classOf(out, "drive-sort-modified")).toContain("hidden @lg:inline-flex");
    expect(classOf(out, "drive-sort-size")).toContain("hidden @lg:inline-flex");
    expect(classOf(out, "drive-sort-name")).not.toContain("hidden");
    expect(out).not.toContain("grid-template-columns");
  });

  it("waits for a wider listing before showing the spaces layout's Owner and Who can see it columns", () => {
    const out = render([doc("d1")], { atScopeTop: false, spaces: true });
    for (const cls of [classOf(out, "drive-list-header"), classOf(out, "drive-item-doc-d1")]) {
      expect(cls).toContain("@2xl:grid-cols-[minmax(0,1fr)_7rem_7.5rem_9.5rem_7.5rem_3.75rem]");
      expect(cls).not.toContain("@lg:grid-cols");
    }
    expect(classOf(out, "drive-sort-modified")).toContain("hidden @2xl:inline-flex");
    expect(classOf(out, "drive-item-owner")).toContain("hidden truncate text-muted-foreground @2xl:block");
  });
});
