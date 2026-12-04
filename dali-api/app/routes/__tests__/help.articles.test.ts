import { beforeEach, describe, expect, it, vi } from "vitest";

const h = vi.hoisted(() => ({
  requireAuth: vi.fn(),
  isNonMember: vi.fn(),
  getUserRoles: vi.fn(),
  visibleHelpArticles: vi.fn(),
}));
vi.mock("~/lib/db.server");
vi.mock("~/lib/auth", () => ({ requireAuth: h.requireAuth, isNonMember: h.isNonMember }));
vi.mock("~/lib/roles", () => ({ getUserRoles: h.getUserRoles }));
vi.mock("~/help/library.server", () => ({
  visibleHelpArticles: h.visibleHelpArticles,
}));

import { loader as listLoader } from "../help.articles._index";
import { handle, loader as articleLoader } from "../help.articles.$slug";

const ROLES = { isLabMemberOrAlum: true };
const article = (slug: string, url = `/help/articles/${slug}`) => ({
  slug,
  title: `Title ${slug}`,
  summary: "Summary.",
  url,
  body: "## Body",
  audience: [],
  flag: null,
  paths: [],
  keywords: [],
});

const call = <T>(fn: (args: never) => T, path: string, params: Record<string, string> = {}) =>
  fn({ request: new Request(`http://localhost${path}`), params, context: {} } as never);

async function thrown(p: unknown): Promise<unknown> {
  try {
    await p;
  } catch (e) {
    return e;
  }
  throw new Error("expected the loader to throw");
}

beforeEach(() => {
  vi.clearAllMocks();
  h.requireAuth.mockResolvedValue({ ok: true, user: { sub: "u1" } });
  h.isNonMember.mockResolvedValue(false);
  h.getUserRoles.mockResolvedValue(ROLES);
});

describe("/help/articles", () => {
  it("lists the articles this member can see", async () => {
    h.visibleHelpArticles.mockResolvedValue([article("rooms")]);
    const result = await call(listLoader, "/help/articles");
    expect(result).toMatchObject({
      articles: [{ slug: "rooms", title: "Title rooms", summary: "Summary.", url: "/help/articles/rooms" }],
    });
    expect(h.visibleHelpArticles).toHaveBeenCalledWith(expect.objectContaining({ userId: "u1", roles: ROLES }));
  });

  it("sends someone outside the lab to the portal", async () => {
    h.isNonMember.mockResolvedValue(true);
    const res = (await call(listLoader, "/help/articles")) as Response;
    expect(res.headers.get("Location")).toBe("/portal");
    expect(h.visibleHelpArticles).not.toHaveBeenCalled();
  });
});

describe("/help/articles/:slug", () => {
  it("returns the article with its nav, outline, section and open action", async () => {
    h.visibleHelpArticles.mockResolvedValue([
      { ...article("rooms"), body: "## Book a room\n\ntext", paths: ["/rooms"] },
      article("calendar"),
    ]);
    const result = (await call(articleLoader, "/help/articles/rooms", { slug: "rooms" })) as Record<string, any>;
    expect(result).toMatchObject({
      title: "Title rooms",
      summary: "Summary.",
      section: "Calendar and rooms",
      outline: [{ id: "book-a-room", text: "Book a room" }],
      action: { label: "Open Title rooms", to: "/rooms" },
    });
    expect(result.nav.sections[0].groups[0].pages.map((p: { slug: string; active: boolean }) => [p.slug, p.active])).toEqual([
      ["calendar", false],
      ["rooms", true],
    ]);
    expect(h.visibleHelpArticles).toHaveBeenCalledWith(expect.objectContaining({ userId: "u1" }));
  });

  it("has no open action when the article has no paths", async () => {
    h.visibleHelpArticles.mockResolvedValue([article("rooms")]);
    expect(await call(articleLoader, "/help/articles/rooms", { slug: "rooms" })).toMatchObject({ action: null });
  });

  it("is a 404 for an article this member can't see", async () => {
    h.visibleHelpArticles.mockResolvedValue([article("rooms")]);
    const e = (await thrown(call(articleLoader, "/help/articles/running-staffing", { slug: "running-staffing" }))) as {
      init: { status: number };
    };
    expect(e.init.status).toBe(404);
  });

  it("is a 404 for a slug that does not exist", async () => {
    h.visibleHelpArticles.mockResolvedValue([]);
    const e = (await thrown(call(articleLoader, "/help/articles/nope", { slug: "nope" }))) as { init: { status: number } };
    expect(e.init.status).toBe(404);
  });

  it("redirects an article that lives on its own page", async () => {
    h.visibleHelpArticles.mockResolvedValue([article("shortcuts", "/help/shortcuts")]);
    const res = (await call(articleLoader, "/help/articles/shortcuts", { slug: "shortcuts" })) as Response;
    expect(res.headers.get("Location")).toBe("/help/shortcuts");
  });

  it("sends someone outside the lab to the portal", async () => {
    h.isNonMember.mockResolvedValue(true);
    const res = (await call(articleLoader, "/help/articles/rooms", { slug: "rooms" })) as Response;
    expect(res.headers.get("Location")).toBe("/portal");
  });

  it("builds the breadcrumb Help / section / article", () => {
    expect(handle.breadcrumbTrail({ title: "Rooms", section: "Calendar and rooms" })).toEqual([
      { label: "Help", to: "/help" },
      { label: "Calendar and rooms" },
      { label: "Rooms" },
    ]);
    expect(handle.breadcrumbTrail({ title: "Rooms", section: null })).toEqual([{ label: "Help", to: "/help" }, { label: "Rooms" }]);
    expect(handle.breadcrumbTrail(undefined)).toBeNull();
  });
});
