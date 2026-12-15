import { describe, expect, it } from "vitest";
import { searchAll, titleMatchRank, withContentHits } from "~/components/drive/browser-items";
import type { DriveTreeScope } from "~/drive/lib/drive-scopes.server";
import type { DriveItem } from "~/drive/lib/drive.server";

const at = new Date("2026-01-01T00:00:00Z");

function doc(id: string, title: string, parentFolderId: string | null = null): DriveItem {
  return { type: "doc", id, title, parentFolderId, iconEmoji: null, updatedAt: at, href: `/documents/${id}` };
}
function folder(id: string, title: string): DriveItem {
  return { type: "folder", id, title, parentFolderId: null, iconEmoji: null, updatedAt: at, href: `/documents/${id}` };
}
function file(id: string, title: string): DriveItem {
  return { type: "file", id, title, parentFolderId: null, iconEmoji: null, updatedAt: at, href: `/documents/file/${id}` };
}

const scopes: DriveTreeScope[] = [
  {
    id: "mine",
    label: "My Drive",
    iconEmoji: null,
    items: [folder("f1", "Onboarding"), doc("d1", "Handbook", "f1"), doc("d2", "Retro notes")],
  },
  { id: "lab", label: "Lab", iconEmoji: null, items: [file("x1", "Budget.xlsx")] },
];

// "tagged onboarding" — d1 and x1 carry it, nothing else does.
const tagged = new Set(["d1", "x1"]);
const byTag = (item: DriveItem) => tagged.has(item.id);

describe("searchAll", () => {
  it("returns nothing when there is neither a query nor a tag filter", () => {
    expect(searchAll(scopes, "", "all")).toEqual([]);
    expect(searchAll(scopes, "   ", "all")).toEqual([]);
  });

  it("matches on title across every scope", () => {
    expect(searchAll(scopes, "o", "all").map((h) => h.item.id).sort()).toEqual([
      "d1",
      "d2",
      "f1",
    ]);
  });

  it("treats a tag filter alone as a valid query", () => {
    expect(searchAll(scopes, "", "all", byTag).map((h) => h.item.id).sort()).toEqual([
      "d1",
      "x1",
    ]);
  });

  it("intersects a query with the tag filter rather than unioning them", () => {
    // "Budget.xlsx" is tagged but doesn't match the text, so it drops out.
    expect(searchAll(scopes, "handbook", "all", byTag).map((h) => h.item.id)).toEqual(["d1"]);
  });

  it("still honours the type filter alongside tags", () => {
    expect(searchAll(scopes, "", "file", byTag).map((h) => h.item.id)).toEqual(["x1"]);
    expect(searchAll(scopes, "", "doc", byTag).map((h) => h.item.id)).toEqual(["d1"]);
  });

  it("reports the scope-and-folder path of each hit", () => {
    const [hit] = searchAll(scopes, "handbook", "all");
    expect(hit.path).toBe("My Drive › Onboarding");
    expect(hit.scope.id).toBe("mine");
  });
});

describe("searchAll location", () => {
  it("carries the item's location so a result can open its folder", () => {
    const [hit] = searchAll(scopes, "handbook", "all");
    expect(hit.location).toMatchObject({ scopeId: "mine", folderId: "f1", path: hit.path });
  });

  it("points a top-level result at its space", () => {
    const [hit] = searchAll(scopes, "budget", "all");
    expect(hit.location).toMatchObject({ scopeId: "lab", folderId: null });
  });
});

const dated = (item: DriveItem, iso: string): DriveItem => ({ ...item, updatedAt: new Date(iso) }) as DriveItem;
const favorites = (items: DriveItem[]): DriveTreeScope => ({ id: "favorites", label: "Favorites", iconEmoji: null, items });
const shared = (items: DriveItem[]): DriveTreeScope => ({ id: "shared", label: "Shared with me", iconEmoji: null, items });

describe("searchAll: one result per item, from its home drive", () => {
  const starred = doc("d2", "Retro notes");
  const withVirtual: DriveTreeScope[] = [favorites([starred]), shared([starred]), ...scopes];

  it("lists a starred or shared item once, even when a virtual space comes first", () => {
    const hits = searchAll(withVirtual, "retro", "all");
    expect(hits.map((h) => h.item.id)).toEqual(["d2"]);
  });

  it("resolves the hit to the real drive, not Favorites or Shared with me", () => {
    expect(searchAll(withVirtual, "retro", "all")[0].scope.id).toBe("mine");
  });

  it("keeps an item that only a virtual space lists", () => {
    const hits = searchAll([shared([doc("s1", "Shared plan")]), ...scopes], "shared plan", "all");
    expect(hits.map((h) => [h.item.id, h.scope.id])).toEqual([["s1", "shared"]]);
  });
});

describe("searchAll: what is not worth finding", () => {
  const notebook = { ...doc("nb", "Weekly notebook"), isNotebook: true } as DriveItem;
  const tab = doc("tab", "Weekly sync notes", "nb");
  const project = { ...folder("p1", "Weekly project"), system: true } as DriveItem;
  const all = [{ id: "lab", label: "Lab", iconEmoji: null, items: [notebook, tab, project, doc("d9", "Weekly plan")] }] as DriveTreeScope[];

  it("leaves out notebook tabs and project or course rows but keeps the notebook", () => {
    expect(searchAll(all, "weekly", "all").map((h) => h.item.id).sort()).toEqual(["d9", "nb"]);
  });
});

describe("searchAll: ranking", () => {
  const items = [
    dated(doc("old-exact", "Plan"), "2026-01-01"),
    dated(doc("new-prefix", "Planning notes"), "2026-06-01"),
    dated(doc("new-word", "Q3 plan"), "2026-06-02"),
    dated(doc("newest-inside", "Replan"), "2026-12-01"),
    dated(doc("old-prefix", "Plans"), "2026-02-01"),
  ];
  const one: DriveTreeScope[] = [{ id: "lab", label: "Lab", iconEmoji: null, items }];

  it("ranks by how well the title matches, then newest first", () => {
    expect(searchAll(one, "plan", "all").map((h) => h.item.id)).toEqual([
      "old-exact",
      "new-prefix",
      "old-prefix",
      "new-word",
      "newest-inside",
    ]);
  });

  it("orders a tag-only search by recency", () => {
    expect(searchAll(one, "", "all", () => true).map((h) => h.item.id)[0]).toBe("newest-inside");
  });

  it("grades a title against the query", () => {
    expect(titleMatchRank("plan", "plan")).toBe(0);
    expect(titleMatchRank("Planning", "plan")).toBe(1);
    expect(titleMatchRank("Q3 Plan", "plan")).toBe(2);
    expect(titleMatchRank("Replan", "plan")).toBe(3);
    expect(titleMatchRank("a.b (draft)", ".b")).toBe(3);
  });
});

describe("withContentHits", () => {
  const titleHits = searchAll(scopes, "handbook", "all");

  it("adds body matches after the title matches, with their snippet", () => {
    const merged = withContentHits(titleHits, [{ id: "d2", snippet: "…the retro covered handbook changes…" }], scopes, "all");
    expect(merged.map((h) => h.item.id)).toEqual(["d1", "d2"]);
    expect(merged[1].snippet).toBe("…the retro covered handbook changes…");
    expect(merged[1].scope.id).toBe("mine");
  });

  it("does not repeat an item the title already matched", () => {
    expect(withContentHits(titleHits, [{ id: "d1", snippet: "x" }], scopes, "all")).toHaveLength(1);
  });

  it("ignores hits for items that are not loaded, and respects the type and tag filters", () => {
    expect(withContentHits([], [{ id: "missing", snippet: "x" }], scopes, "all")).toEqual([]);
    expect(withContentHits([], [{ id: "d2", snippet: "x" }], scopes, "file")).toEqual([]);
    expect(withContentHits([], [{ id: "d2", snippet: "x" }], scopes, "all", () => false)).toEqual([]);
  });

  it("resolves a hit to its home drive when a virtual space also lists it", () => {
    const merged = withContentHits([], [{ id: "d2", snippet: "x" }], [favorites([doc("d2", "Retro notes")]), ...scopes], "all");
    expect(merged[0].scope.id).toBe("mine");
  });
});
