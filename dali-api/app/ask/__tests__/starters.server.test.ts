import { beforeEach, describe, expect, it, vi } from "vitest";

const h = vi.hoisted(() => ({ visibleHelpArticles: vi.fn() }));
vi.mock("~/lib/db.server");
vi.mock("~/help/library.server", () => ({ visibleHelpArticles: h.visibleHelpArticles }));

import { buildStarterIndex, NEW_MEMBER_DAYS, starterAudience } from "../starters.server";
import { parseAskPage } from "../page-context";

const ARTICLE = (slug: string, questions: string[]) => ({
  slug,
  title: slug.toUpperCase(),
  summary: "s",
  audience: [],
  flag: null,
  paths: [`/${slug}`],
  keywords: [],
  questions,
  url: `/help/articles/${slug}`,
  body: "b",
});

beforeEach(() => vi.resetAllMocks());

describe("starterAudience", () => {
  const now = new Date("2026-12-05T12:00:00Z");
  const days = (n: number) => new Date(now.getTime() - n * 86_400_000);

  it("puts Core first, then alumni, then new members, then everyone else", () => {
    expect(starterAudience({ isCore: true, hasAlumniView: true }, days(1), now)).toBe("core");
    expect(starterAudience({ isCore: false, hasAlumniView: true }, days(1), now)).toBe("alumni");
    expect(starterAudience({ isCore: false, hasAlumniView: false }, days(NEW_MEMBER_DAYS - 1), now)).toBe("new");
    expect(starterAudience({ isCore: false, hasAlumniView: false }, days(NEW_MEMBER_DAYS + 1), now)).toBe("member");
    expect(starterAudience({ isCore: false, hasAlumniView: false }, null, now)).toBe("member");
  });
});

describe("buildStarterIndex", () => {
  const viewer = (roles: object) => ({ userId: "u1", roles: roles as never });

  it("lists only the articles help shows this viewer, with their questions", async () => {
    h.visibleHelpArticles.mockResolvedValue([ARTICLE("rooms", ["q1?", "q2?"]), ARTICLE("quiet", [])]);
    const index = await buildStarterIndex(viewer({ isLabMember: true, isCore: false, hasAlumniView: false }), null);
    expect(index.articles).toEqual([{ slug: "rooms", title: "ROOMS", paths: ["/rooms"], questions: ["q1?", "q2?"] }]);
    expect(h.visibleHelpArticles).toHaveBeenCalledWith(viewer({ isLabMember: true, isCore: false, hasAlumniView: false }));
  });

  it("includes developer docs pages for current members only", async () => {
    h.visibleHelpArticles.mockResolvedValue([]);
    const member = await buildStarterIndex(viewer({ isLabMember: true, isCurrentMember: true, isCore: false, hasAlumniView: false }), null);
    expect(member.docs.map((d) => d.slug)).toContain("building/overview");
    expect(member.docs.every((d) => d.questions.length > 0)).toBe(true);
    const outsider = await buildStarterIndex(viewer({ isLabMember: false, isCore: true, hasAlumniView: false }), null);
    expect(outsider.docs).toEqual([]);
    const alum = await buildStarterIndex(viewer({ isLabMember: true, isCurrentMember: false, isCore: false, hasAlumniView: true }), null);
    expect(alum.docs).toEqual([]);
  });
});

describe("parseAskPage", () => {
  it("keeps a path, article slug and title, collapsing whitespace", () => {
    expect(parseAskPage({ path: "/rooms", articleSlug: "rooms", title: " Rooms\n page " })).toEqual({
      path: "/rooms",
      articleSlug: "rooms",
      title: "Rooms page",
    });
  });

  it("accepts a docs slug and a page with only a path", () => {
    expect(parseAskPage({ path: "/docs/building/overview", articleSlug: "docs/building/overview" })?.articleSlug).toBe(
      "docs/building/overview",
    );
    expect(parseAskPage({ path: "/calendar" })).toEqual({ path: "/calendar", articleSlug: null, title: null });
  });

  it.each([[null], ["rooms"], [{}], [{ path: "rooms" }], [{ path: "//evil.example" }], [{ path: 3 }]])(
    "rejects %j",
    (value) => {
      expect(parseAskPage(value)).toBeNull();
    },
  );

  it("drops a slug with odd characters and caps long values", () => {
    expect(parseAskPage({ path: "/x", articleSlug: "../secret" })?.articleSlug).toBeNull();
    expect(parseAskPage({ path: "/x", articleSlug: "A B" })?.articleSlug).toBeNull();
    const long = parseAskPage({ path: `/${"a".repeat(500)}`, title: "t".repeat(500) });
    expect(long?.path).toHaveLength(300);
    expect(long?.title).toHaveLength(120);
  });
});
