import { describe, it, expect, beforeEach, vi } from "vitest";

const m = vi.hoisted(() => ({ resolve: vi.fn() }));

vi.mock("~/lib/db.server", () => ({
  prisma: { page: { findUnique: vi.fn() } },
}));
vi.mock("~/lib/pageAccess.server", () => ({ PAGE_ACCESS_SELECT: { id: true }, resolvePageGeneralAccess: m.resolve }));

import { prisma } from "~/lib/db.server";
import { isPublicDoc, publicDocRedirectForPath } from "~/lib/public-doc.server";

const findUnique = vi.mocked(prisma.page.findUnique);
const page = (linkAccess: string, archivedAt: Date | null = null) => ({ id: "abc", workspaceType: "Lab", workspaceId: null, linkAccess, archivedAt });

beforeEach(() => {
  findUnique.mockReset();
  m.resolve.mockReset();
  m.resolve.mockResolvedValue({ linkAccess: "Public", linkPermission: "View" });
});

describe("publicDocRedirectForPath", () => {
  it("sends a public doc's canonical URL to its read-only view", async () => {
    findUnique.mockResolvedValue(page("Public") as never);
    const res = await publicDocRedirectForPath("/documents/abc");
    expect(res?.status).toBe(302);
    expect(res?.headers.get("Location")).toBe("/documents/abc/public");
  });

  it("falls through for restricted, lab-only, archived, or missing docs without resolving anything", async () => {
    findUnique.mockResolvedValue(page("LabMembers") as never);
    expect(await publicDocRedirectForPath("/documents/abc")).toBeNull();
    findUnique.mockResolvedValue(page("Public", new Date()) as never);
    expect(await publicDocRedirectForPath("/documents/abc")).toBeNull();
    findUnique.mockResolvedValue(null);
    expect(await publicDocRedirectForPath("/documents/abc")).toBeNull();
    expect(m.resolve).not.toHaveBeenCalled();
  });

  it("ignores every other path without touching the database", async () => {
    expect(await publicDocRedirectForPath("/documents/abc/public")).toBeNull();
    expect(await publicDocRedirectForPath("/drive")).toBeNull();
    expect(findUnique).not.toHaveBeenCalled();
  });
});

describe("isPublicDoc", () => {
  it("requires the resolved access to be Public and the page not archived", async () => {
    expect(await isPublicDoc(page("Public"))).toBe(true);
    expect(await isPublicDoc(page("Restricted"))).toBe(false);
    expect(await isPublicDoc(page("Public", new Date()))).toBe(false);
  });

  it("is not public when the page sits in a limited folder, even if it says Public", async () => {
    m.resolve.mockResolvedValue({ linkAccess: "Restricted", linkPermission: "View" });
    expect(await isPublicDoc(page("Public"))).toBe(false);
  });

  it("resolves Inherit, and never treats Inherit as Public by itself", async () => {
    expect(await isPublicDoc(page("Inherit"))).toBe(true);
    m.resolve.mockResolvedValue({ linkAccess: "LabMembers", linkPermission: "Edit" });
    expect(await isPublicDoc(page("Inherit"))).toBe(false);
  });
});
