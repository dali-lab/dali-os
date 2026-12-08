import { beforeEach, describe, expect, it, vi } from "vitest";

const h = vi.hoisted(() => ({
  requireAuth: vi.fn(),
  getUserRoles: vi.fn(),
  visibleHelpArticles: vi.fn(),
  findHelpArticle: vi.fn(),
}));

vi.mock("~/lib/auth", () => ({ requireAuth: h.requireAuth }));
vi.mock("~/lib/roles", () => ({ getUserRoles: h.getUserRoles }));
vi.mock("~/help/library.server", () => ({ visibleHelpArticles: h.visibleHelpArticles, findHelpArticle: h.findHelpArticle }));

import { loader as pagesLoader } from "../api.help.pages";
import { loader as articleLoader } from "../api.help.articles.$slug";

const pages = () =>
  pagesLoader({ request: new Request("http://x/api/help/pages") } as Parameters<typeof pagesLoader>[0]) as Promise<Response>;
const article = (slug: string) =>
  articleLoader({ request: new Request(`http://x/api/help/articles/${slug}`), params: { slug } } as Parameters<
    typeof articleLoader
  >[0]) as Promise<Response>;

const drive = {
  slug: "drive",
  title: "Using Drive",
  summary: "Find things.",
  body: "## Browse",
  url: "/help/articles/drive",
  paths: ["/drive"],
  audience: [],
  flag: null,
  keywords: ["files"],
  questions: [],
};

beforeEach(() => {
  vi.resetAllMocks();
  h.requireAuth.mockResolvedValue({ ok: true, user: { sub: "u1" } });
  h.getUserRoles.mockResolvedValue({ isLabMemberOrAlum: true });
});

describe("GET /api/help/pages", () => {
  it("returns the auth failure as is", async () => {
    const denied = new Response(null, { status: 401 });
    h.requireAuth.mockResolvedValue({ ok: false, response: denied });
    expect(await pages()).toBe(denied);
  });

  it("lists the viewer's articles that describe a page, with only what matching needs", async () => {
    h.visibleHelpArticles.mockResolvedValue([drive, { ...drive, slug: "faq", paths: [] }]);
    const res = await pages();
    expect(h.visibleHelpArticles).toHaveBeenCalledWith(expect.objectContaining({ userId: "u1" }));
    expect(await res.json()).toEqual({ articles: [{ slug: "drive", title: "Using Drive", paths: ["/drive"] }] });
    expect(res.headers.get("Cache-Control")).toBe("private, no-store");
  });
});

describe("GET /api/help/articles/:slug", () => {
  it("returns the auth failure as is", async () => {
    const denied = new Response(null, { status: 401 });
    h.requireAuth.mockResolvedValue({ ok: false, response: denied });
    expect(await article("drive")).toBe(denied);
  });

  it("is not found when the viewer can't see the article", async () => {
    h.findHelpArticle.mockResolvedValue(null);
    expect((await article("core-only")).status).toBe(404);
    expect(h.findHelpArticle).toHaveBeenCalledWith(expect.objectContaining({ userId: "u1" }), "core-only");
  });

  it("returns the article's text", async () => {
    h.findHelpArticle.mockResolvedValue(drive);
    expect(await (await article("drive")).json()).toEqual({
      slug: "drive",
      title: "Using Drive",
      summary: "Find things.",
      body: "## Browse",
      url: "/help/articles/drive",
    });
  });
});
