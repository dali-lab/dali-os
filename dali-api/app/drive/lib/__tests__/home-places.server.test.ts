import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("~/lib/db.server", () => ({ prisma: { userFavorite: { findMany: vi.fn() } } }));
vi.mock("~/lib/pageAccess.server", () => ({ getPageAccessBulk: vi.fn() }));
vi.mock("~/lib/fileAccess.server", () => ({ fileCapabilitiesBulk: vi.fn() }));
vi.mock("~/drive/lib/item-access.server", () => ({ pageCapabilities: vi.fn() }));

import { prisma } from "~/lib/db.server";
import { fileCapabilitiesBulk } from "~/lib/fileAccess.server";
import { getPageAccessBulk } from "~/lib/pageAccess.server";
import { pageCapabilities } from "~/drive/lib/item-access.server";
import { withPlaces } from "../home-places.server";
import type { HomeItem } from "../space-ui";

const request = new Request("http://x.test/drive");
const favorites = vi.mocked(prisma.userFavorite.findMany);
const row = (id: string, workspaceType: string, workspaceId: string | null, parentPageId: string | null = null) => ({ id, workspaceType, workspaceId, parentPageId }) as never;
const file = (id: string, over: object = {}) => ({ id, projectId: null, workspaceType: "Lab", workspaceId: null, folderPageId: null, ...over });
const items = (...ids: string[]) => ids.map((id) => ({ id, kind: "doc", title: id, href: "", spaceLabel: "", at: "" }) as HomeItem);

beforeEach(() => {
  vi.resetAllMocks();
  favorites.mockResolvedValue([]);
  vi.mocked(getPageAccessBulk).mockResolvedValue(new Map());
  vi.mocked(fileCapabilitiesBulk).mockResolvedValue(new Map());
  vi.mocked(pageCapabilities).mockResolvedValue({ view: true, edit: true, organize: true, delete: true, share: true });
});

describe("withPlaces", () => {
  it("names the space and folder that list each page", async () => {
    const pages = [
      row("note", "Member", "u1", "f1"),
      row("theirs", "Member", "u2", "f2"),
      row("lab", "Lab", null),
      row("core", "Core", null),
      row("top", "Project", "p1"),
      row("deep", "Project", "p1", "f3"),
      row("course", "EducationOffering", "o1"),
    ];
    const out = await withPlaces("u1", items("note", "theirs", "lab", "core", "top", "deep", "course"), { pages, files: [] }, request);
    expect(Object.fromEntries(out.map((i) => [i.id, [i.place!.scope, i.place!.parentFolderId]]))).toEqual({
      note: ["mine", "f1"],
      theirs: ["shared", null],
      lab: ["lab", null],
      core: ["core", null],
      top: ["projects", "p1"],
      deep: ["projects", "f3"],
      course: ["education", "o1"],
    });
  });

  it("asks for each page's capabilities with the access read once for all of them", async () => {
    const access = { canView: true, canEdit: false, canComment: false };
    vi.mocked(getPageAccessBulk).mockResolvedValue(new Map([["a", access]]));
    vi.mocked(pageCapabilities).mockResolvedValue({ view: true, edit: false, organize: false, delete: false, share: false });
    const pages = [row("a", "Lab", null), row("unlisted", "Lab", null)];
    const [a] = await withPlaces("u1", items("a"), { pages, files: [] }, request);
    expect(a.place!.can).toEqual({ edit: false, organize: false, delete: false, share: false });
    expect(getPageAccessBulk).toHaveBeenCalledTimes(1);
    expect(vi.mocked(pageCapabilities).mock.calls).toEqual([["u1", pages[0], request, { withShare: true, access }]]);
  });

  it("marks only the viewer's own favorites", async () => {
    favorites.mockResolvedValue([{ pageId: "a" }] as never);
    const out = await withPlaces("u1", items("a", "b"), { pages: [row("a", "Lab", null), row("b", "Lab", null)], files: [] }, request);
    expect(out.map((i) => i.place!.favorited)).toEqual([true, false]);
    expect(favorites.mock.calls[0]![0]!.where).toEqual({ userId: "u1", favoritedAt: { not: null }, pageId: { in: ["a", "b"] } });
  });

  it("places files by project, folder and drive, and lets no one act on a file it has no answer for", async () => {
    vi.mocked(fileCapabilitiesBulk).mockResolvedValue(new Map([["pf", { edit: true, share: false }]]));
    const files = [file("pf", { projectId: "p1", workspaceType: null }), file("lf", { folderPageId: "f1" })];
    const [pf, lf] = await withPlaces("u1", items("pf", "lf"), { pages: [], files }, request);
    expect(pf.place).toEqual({ scope: "projects", parentFolderId: "p1", favorited: false, can: { edit: true, organize: true, delete: true, share: false } });
    expect(lf.place).toEqual({ scope: "lab", parentFolderId: "f1", favorited: false, can: { edit: false, organize: false, delete: false, share: false } });
  });
});
