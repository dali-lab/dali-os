import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("~/lib/db.server", () => ({
  prisma: { page: { findMany: vi.fn() }, projectFile: { findMany: vi.fn() } },
}));
vi.mock("~/lib/pageAccess.server", () => ({ PAGE_ACCESS_SELECT: {}, getPageAccessBulk: vi.fn() }));
vi.mock("~/lib/photo", () => ({ resolvePhotoUrl: vi.fn(async (key: string | null) => (key ? `signed:${key}` : null)) }));

import { prisma } from "~/lib/db.server";
import { getPageAccessBulk } from "~/lib/pageAccess.server";
import { loadKeyDocuments, loadWhatsNew } from "../overview.server";

const pages = vi.mocked(prisma.page.findMany);
const files = vi.mocked(prisma.projectFile.findMany);
const NOW = new Date("2027-01-31T12:00:00.000Z");
const ada = { id: "u1", firstName: "Ada", lastName: "Lovelace", photoUrl: "ada.jpg" };

function deny(...ids: string[]) {
  vi.mocked(getPageAccessBulk).mockImplementation(
    async (_u, rows) => new Map(rows.map((r) => [r.id, { canView: !ids.includes(r.id) }])) as never,
  );
}

beforeEach(() => {
  vi.clearAllMocks();
  pages.mockResolvedValue([]);
  files.mockResolvedValue([]);
  deny();
});

describe("loadKeyDocuments", () => {
  const load = () =>
    loadKeyDocuments({ projectId: "p1", viewerId: "u1", prdPageId: "prd", sow: { pageId: "sow", termCode: "27W" } });
  const page = (id: string, kind = "FreeForm") => ({ id, title: `Title ${id}`, kind });

  it("lists pinned pages by title, then the requirements and statement of work by name", async () => {
    pages.mockResolvedValue([page("sow"), page("pin", "Slides"), page("prd")] as never);
    expect(await load()).toEqual([
      { id: "pin", label: "Title pin", meta: null, href: "/slides/pin" },
      { id: "prd", label: "Product requirements", meta: null, href: "/documents/prd" },
      { id: "sow", label: "Statement of work", meta: "27W", href: "/documents/sow" },
    ]);
  });

  it("leaves out anything the viewer can't open", async () => {
    pages.mockResolvedValue([page("sow"), page("pin"), page("prd")] as never);
    deny("sow", "pin");
    expect((await load()).map((d) => d.id)).toEqual(["prd"]);
  });
});

describe("loadWhatsNew", () => {
  const item = (id: string, type: string) => ({ id, type, title: `Title ${id}`, href: `/open/${id}` }) as never;
  const load = (items: never[], over = {}) => loadWhatsNew({ items, joins: [], overviewPageId: "about", now: NOW, ...over });

  it("asks only about documents and files the viewer was given", async () => {
    await load([item("d1", "doc"), item("f1", "file"), item("folder", "folder"), item("about", "doc")]);
    expect(pages.mock.calls[0]![0]!.where!.id).toEqual({ in: ["d1"] });
    expect(files.mock.calls[0]![0]!.where!.id).toEqual({ in: ["f1"] });
  });

  it("reads nothing when there is nothing to see", async () => {
    expect(await load([])).toEqual([]);
    expect(pages).not.toHaveBeenCalled();
    expect(files).not.toHaveBeenCalled();
  });

  it("says who added each document, set of notes and file", async () => {
    const row = (id: string, day: string, extra = {}) => ({
      id,
      kind: "FreeForm",
      meetingNoteId: null,
      createdAt: new Date(`2027-01-${day}T00:00:00Z`),
      createdBy: ada,
      ...extra,
    });
    pages.mockResolvedValue([row("d1", "20"), row("n1", "22", { meetingNoteId: "m1" }), row("w1", "19", { kind: "Whiteboard" })] as never);
    files.mockResolvedValue([{ id: "f1", createdAt: new Date("2027-01-21T00:00:00Z"), versions: [{ uploadedBy: ada }] }] as never);
    const news = await load([item("d1", "doc"), item("n1", "doc"), item("w1", "doc"), item("f1", "file")]);
    expect(news.map((n) => [n.title, n.detail, n.href])).toEqual([
      ["Title n1", "Ada Lovelace added meeting notes", "/open/n1"],
      ["Title f1", "Ada Lovelace added a file", "/open/f1"],
      ["Title d1", "Ada Lovelace added a document", "/open/d1"],
      ["Title w1", "Ada Lovelace added a whiteboard", "/open/w1"],
    ]);
    expect(news[0]!.person!.photoUrl).toBe("signed:ada.jpg");
  });
});
