import { describe, it, expect, vi, beforeEach } from "vitest";

vi.mock("~/lib/db.server", () => ({ prisma: { page: { findUnique: vi.fn() } } }));
vi.mock("~/lib/pageAccess.server", () => ({ getPageAccess: vi.fn(), PAGE_ACCESS_SELECT: { id: true } }));

import { prisma } from "~/lib/db.server";
import { getPageAccess } from "~/lib/pageAccess.server";
import { loadEditablePage } from "~/mcp/tools/editable-page";

const find = prisma.page.findUnique as unknown as ReturnType<typeof vi.fn>;
const row = (over: Record<string, unknown> = {}) => ({
  id: "p1",
  workspaceType: "Core",
  workspaceId: null,
  kind: "FreeForm",
  archivedAt: null,
  contentDocId: null,
  ...over,
});

beforeEach(() => {
  vi.resetAllMocks();
  find.mockResolvedValue(row());
  vi.mocked(getPageAccess).mockResolvedValue({ canView: true, canEdit: true, canComment: true });
});

describe("loadEditablePage", () => {
  it.each(["Lab", "Core", "Project", "Member", "EducationOffering"])("opens a %s page for someone who can edit it", async (workspaceType) => {
    find.mockResolvedValue(row({ workspaceType }));
    expect(await loadEditablePage("u1", "p1")).toMatchObject({ id: "p1", workspaceType });
  });

  it("refuses a Core page to someone with no edit access", async () => {
    vi.mocked(getPageAccess).mockResolvedValue({ canView: false, canEdit: false, canComment: false });
    await expect(loadEditablePage("u1", "p1")).rejects.toMatchObject({ status: 403 });
  });

  it("refuses a page with no body", async () => {
    find.mockResolvedValue(row({ kind: "Folder" }));
    await expect(loadEditablePage("u1", "p1")).rejects.toMatchObject({ status: 400 });
  });
});
