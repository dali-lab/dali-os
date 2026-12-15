import { describe, it, expect, vi, beforeEach } from "vitest";

vi.mock("~/lib/db.server");
vi.mock("~/lib/collab-token.server", () => ({ getCollabToken: vi.fn(async () => "tok") }));
vi.mock("~/lib/presence-user.server", () => ({ getPresenceUser: vi.fn(async () => ({ name: "Ada Lovelace" })) }));
vi.mock("~/partners/lib/partner-auth.server", () => ({ requirePartner: vi.fn() }));
vi.mock("~/partners/lib/partner-access", () => ({ partnerHasProjectAccess: vi.fn() }));

import { prisma } from "~/lib/db.server";
import { requirePartner } from "~/partners/lib/partner-auth.server";
import { partnerHasProjectAccess } from "~/partners/lib/partner-access";
import { handle, loader } from "~/partners/routes/partner.projects.$id.pages.$pageId";

const db = prisma as any;

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(requirePartner).mockResolvedValue({ auth: { user: { sub: "u1", firstName: "Ada", lastName: "L", email: "a@example.org" } } } as never);
  vi.mocked(partnerHasProjectAccess).mockResolvedValue(true);
});

const run = () =>
  loader({ request: new Request("http://localhost/x"), params: { id: "p1", pageId: "pg1" }, context: {} } as never);

describe("shared doc loader", () => {
  it("returns the project and page names and emoji for the breadcrumb", async () => {
    db.page.findFirst.mockResolvedValue({ id: "pg1", title: "Brief", iconEmoji: "📝" });
    db.project.findUnique.mockResolvedValue({ name: "Atlas", iconEmoji: "🚀" });
    const data = await run();
    expect(data).toMatchObject({
      projectId: "p1",
      projectName: "Atlas",
      projectEmoji: "🚀",
      page: { id: "pg1", title: "Brief", iconEmoji: "📝" },
    });
  });

  it("404s a page that is not shared with partners", async () => {
    db.page.findFirst.mockResolvedValue(null);
    await expect(run()).rejects.toMatchObject({ status: 404 });
  });

  it("404s a project the partner cannot see", async () => {
    vi.mocked(partnerHasProjectAccess).mockResolvedValue(false);
    await expect(run()).rejects.toMatchObject({ status: 404 });
  });
});

describe("shared doc breadcrumb", () => {
  it("runs from the project, with its emoji, to the page", () => {
    const trail = handle.breadcrumbTrail({
      projectId: "p1",
      projectName: "Atlas",
      projectEmoji: "🚀",
      page: { title: "Brief", iconEmoji: "📝" },
    });
    expect(trail.map((c) => [c.label, c.to, c.emoji])).toEqual([
      ["Atlas", "/partner/projects/p1", "🚀"],
      ["Brief", undefined, "📝"],
    ]);
  });

  it("falls back to icons when no emoji is set", () => {
    const trail = handle.breadcrumbTrail({
      projectId: "p1",
      projectName: "Atlas",
      projectEmoji: null,
      page: { title: "Brief", iconEmoji: null },
    });
    expect(trail.every((c) => c.emoji == null && c.icon)).toBe(true);
  });
});
