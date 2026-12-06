import { describe, expect, it, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { DndContext } from "@dnd-kit/core";
import { ScopeContents } from "~/components/drive/ScopeContents";
import { SearchResults } from "~/components/drive/SearchResults";
import { searchAll } from "~/components/drive/browser-items";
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

function render(listing: DriveItem[], opts: { atScopeTop: boolean; viewMode?: "list" | "grid" }) {
  return renderToStaticMarkup(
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
    </DndContext>,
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
    expect(out).toContain("data-empty-state-art");
    expect(out).toContain('This folder is empty.<span class="touch:hidden"> Drop files here to upload.</span>');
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
