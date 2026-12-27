import { describe, it, expect, beforeEach, vi } from "vitest";

vi.mock("~/lib/db.server", () => {
  const prisma: any = { page: { findFirst: vi.fn(), create: vi.fn() }, event: { create: vi.fn() }, $executeRaw: vi.fn() };
  prisma.$transaction = vi.fn((fn: (tx: unknown) => unknown) => fn(prisma));
  return { prisma };
});
vi.mock("~/drive/lib/page-names.server", () => ({
  uniqueTitle: vi.fn(async ({ title }: { title: string }) => title),
}));
vi.mock("~/lib/live-deck.server", () => ({ ensureLiveDeck: vi.fn() }));

import { prisma } from "~/lib/db.server";
import { createLabPage, createProjectPage } from "~/lib/pages.server";

const m = prisma as any;
const created = () => m.page.create.mock.calls[0][0].data;

beforeEach(() => {
  vi.resetAllMocks();
  m.$transaction.mockImplementation((fn: (tx: unknown) => unknown) => fn(m));
  m.page.findFirst.mockResolvedValue(null);
  m.page.create.mockResolvedValue({ id: "new" });
});

describe("a new Lab page's general access", () => {
  it("starts lab-wide with edit at the top level of the Lab", async () => {
    await createLabPage({ title: "Doc", createdById: "u1" });
    expect(created()).toMatchObject({ linkAccess: "LabMembers", linkPermission: "Edit" });
  });

  it("starts as Inherit inside a folder", async () => {
    await createLabPage({ title: "Doc", createdById: "u1", parentPageId: "folder" });
    expect(created()).toMatchObject({ linkAccess: "Inherit", linkPermission: "View" });
  });

  it("stays Restricted when the caller asks for it, even in a folder", async () => {
    await createLabPage({ title: "Doc", createdById: "u1", parentPageId: "folder", restricted: true });
    expect(created()).toMatchObject({ linkAccess: "Restricted", linkPermission: "View" });
  });
});

describe("a new project page's general access", () => {
  it("keeps the explicit default at the top level of the project", async () => {
    await createProjectPage({ projectId: "p1", title: "Doc", createdById: "u1" });
    expect(created()).not.toHaveProperty("linkAccess");
  });

  it("starts as Inherit inside a folder", async () => {
    await createProjectPage({ projectId: "p1", title: "Doc", createdById: "u1", parentPageId: "folder" });
    expect(created().linkAccess).toBe("Inherit");
  });

  it("does not start meeting pages as Inherit", async () => {
    await createProjectPage({ projectId: "p1", title: "Notes", createdById: "u1", parentPageId: "nb", meetingNoteId: "m1" });
    expect(created()).not.toHaveProperty("linkAccess");
  });
});
