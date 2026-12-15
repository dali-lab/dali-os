import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("~/lib/db.server");
vi.mock("~/lib/roles", async (orig) => ({
  ...(await orig<typeof import("~/lib/roles")>()),
  isLabMentor: vi.fn(),
}));
vi.mock("~/lib/feature-flags.server", () => ({ isFeatureEnabled: vi.fn() }));

import { prisma } from "~/lib/db.server";
import { isLabMentor, type UserRoles } from "~/lib/roles";
import { isFeatureEnabled } from "~/lib/feature-flags.server";
import { findHelpArticle, helpArticles, loadHelpArticles, shortcutsArticle, visibleHelpArticles } from "../library.server";
import { parseHelpArticle, type HelpArticleDoc } from "../article-format";

const NONE: UserRoles = {
  isLabMember: false,
  isCurrentMember: false,
  isCore: false,
  isAdmin: false,
  isDomainLead: false,
  isInstructor: false,
  isInterviewer: false,
  hasAlumniView: false,
  isStaff: false,
  canViewForms: false,
  canViewStaffing: false,
};
const MEMBER = { ...NONE, isLabMember: true };
const viewer = (roles: Partial<UserRoles> = {}) => ({ userId: "u1", roles: { ...MEMBER, ...roles } });

const doc = (slug: string, header = "") => parseHelpArticle(slug, `---\ntitle: ${slug}\nsummary: s\n${header}\n---\nBody`);
const slugs = (as: HelpArticleDoc[]) => as.map((a) => a.slug);

beforeEach(() => {
  vi.mocked(isLabMentor).mockReset().mockResolvedValue(false);
  vi.mocked(isFeatureEnabled).mockReset().mockResolvedValue(false);
  vi.mocked(prisma.cycleReviewer.findFirst).mockReset().mockResolvedValue(null);
});

describe("visibleHelpArticles", () => {
  const all = doc("all");
  const core = doc("core", "audience: [core]");
  const leads = doc("leads", "audience: [domain-lead, admin]");
  const mentors = doc("mentors", "audience: [mentor, core]");

  it("shows unrestricted articles to every lab member and hides the rest", async () => {
    expect(slugs(await visibleHelpArticles(viewer(), [all, core, leads]))).toEqual(["all"]);
  });

  it("shows an article when any one of its audiences matches", async () => {
    expect(slugs(await visibleHelpArticles(viewer({ isAdmin: true }), [core, leads]))).toEqual(["leads"]);
    expect(slugs(await visibleHelpArticles(viewer({ isDomainLead: true }), [leads]))).toEqual(["leads"]);
  });

  it("shows nothing to someone who isn't in the lab", async () => {
    expect(await visibleHelpArticles({ userId: "u1", roles: NONE }, [all])).toEqual([]);
  });

  it("asks whether someone mentors only when an article needs it, and once", async () => {
    await visibleHelpArticles(viewer(), [all, core]);
    expect(isLabMentor).not.toHaveBeenCalled();

    vi.mocked(isLabMentor).mockResolvedValue(true);
    const mentors2 = doc("mentors2", "audience: [mentor]");
    expect(slugs(await visibleHelpArticles(viewer(), [mentors, mentors2]))).toEqual(["mentors", "mentors2"]);
    expect(isLabMentor).toHaveBeenCalledTimes(1);
    expect(isLabMentor).toHaveBeenCalledWith("u1", undefined, undefined);
  });

  it("skips the mentor check when another audience already matches", async () => {
    expect(slugs(await visibleHelpArticles(viewer({ isCore: true }), [doc("m", "audience: [core, mentor]")]))).toEqual(["m"]);
    expect(isLabMentor).not.toHaveBeenCalled();
  });

  const alumniView = viewer({ hasAlumniView: true });
  const current = viewer({ isCurrentMember: true });

  it("shows the alumni view only articles marked for alumni", async () => {
    const alumni = doc("alumni", "audience: [alumni]");
    const members = doc("members", "audience: [member]");
    expect(slugs(await visibleHelpArticles(alumniView, [all, alumni, members, core]))).toEqual(["alumni"]);
  });

  it("shows current members, Core and Admin every article marked for alumni or for members", async () => {
    const alumni = doc("alumni", "audience: [alumni]");
    const members = doc("members", "audience: [member]");
    expect(slugs(await visibleHelpArticles(current, [all, alumni, members]))).toEqual(["all", "alumni", "members"]);
    const coreOnly = { userId: "u1", roles: { ...NONE, isCore: true } };
    expect(slugs(await visibleHelpArticles(coreOnly, [all, alumni, members]))).toEqual(["all", "alumni", "members"]);
  });

  it("keeps an alumni article to its other audiences outside the alumni view", async () => {
    const both = doc("both", "audience: [alumni, core]");
    expect(slugs(await visibleHelpArticles(alumniView, [both]))).toEqual(["both"]);
    expect(await visibleHelpArticles(current, [both])).toEqual([]);
    expect(slugs(await visibleHelpArticles(viewer({ isCore: true }), [both]))).toEqual(["both"]);
  });

  it("shows an article to an alum through another audience they match", async () => {
    const hiring = doc("hiring", "audience: [member, interviewer]");
    expect(slugs(await visibleHelpArticles(viewer({ hasAlumniView: true, isInterviewer: true }), [hiring]))).toEqual(["hiring"]);
    expect(await visibleHelpArticles(alumniView, [hiring])).toEqual([]);
  });

  it("shows a reviewer article to someone who reviews on any cycle, asking once", async () => {
    const a = doc("a", "audience: [reviewer]");
    const b = doc("b", "audience: [reviewer]");
    expect(await visibleHelpArticles(alumniView, [a])).toEqual([]);
    vi.mocked(prisma.cycleReviewer.findFirst).mockClear().mockResolvedValue({ id: "r1" } as never);
    expect(slugs(await visibleHelpArticles(alumniView, [a, b]))).toEqual(["a", "b"]);
    expect(prisma.cycleReviewer.findFirst).toHaveBeenCalledTimes(1);
    expect(prisma.cycleReviewer.findFirst).toHaveBeenCalledWith({ where: { userId: "u1" }, select: { id: true } });
  });

  it("skips the reviewer check when the article has no reviewer audience", async () => {
    await visibleHelpArticles(alumniView, [all, core, doc("m", "audience: [member]")]);
    expect(prisma.cycleReviewer.findFirst).not.toHaveBeenCalled();
  });

  it("gives the alumni view help for its own pages and Drive, and nothing else", async () => {
    vi.mocked(isFeatureEnabled).mockResolvedValue(true);
    const alum = slugs(await visibleHelpArticles(alumniView, helpArticles()));
    expect([...alum].sort()).toEqual(
      [
        "ai-assistant-document-edits", "ai-assistants", "alumni", "alumni-game", "alumni-onboarding", "ask-dali",
        "community", "community-map", "desktop-app", "documents", "drive", "drive-spaces", "form-prefill", "forms",
        "getting-started", "mobile-app", "notifications", "opportunities", "people", "powerpoint-slides",
        "presenting-slides", "profile-and-settings", "refer-a-partner", "resources", "search", "sharing",
        "shortcuts", "signing", "slides",
      ].sort(),
    );
  });

  it("keeps every article a current member saw before alumni had to opt in", async () => {
    vi.mocked(isFeatureEnabled).mockResolvedValue(true);
    const member = slugs(await visibleHelpArticles(current, helpArticles()));
    const unrestricted = helpArticles().filter((a) => a.audience.every((w) => w === "alumni" || w === "member"));
    expect(member).toEqual(expect.arrayContaining(unrestricted.map((a) => a.slug)));
    expect(member).toEqual(expect.arrayContaining(["hiring", "staffing", "projects", "calendar", "meetings"]));
  });

  it("hides a flagged article unless the flag is on for this person", async () => {
    const flagged = doc("flagged", "flag: email-personal");
    expect(await visibleHelpArticles(viewer(), [flagged])).toEqual([]);
    vi.mocked(isFeatureEnabled).mockClear().mockResolvedValue(true);
    expect(slugs(await visibleHelpArticles(viewer(), [flagged, doc("again", "flag: email-personal")]))).toEqual(["flagged", "again"]);
    expect(isFeatureEnabled).toHaveBeenCalledTimes(1);
    expect(isFeatureEnabled).toHaveBeenCalledWith("email-personal", "u1", MEMBER, undefined);
  });

  it("hides an article whose flag doesn't exist", async () => {
    vi.mocked(isFeatureEnabled).mockResolvedValue(true);
    expect(await visibleHelpArticles(viewer(), [doc("x", "flag: no-such-flag")])).toEqual([]);
  });
});

describe("loadHelpArticles", () => {
  it("names each article after its file, adds the shortcuts article, and sorts by title", () => {
    const articles = loadHelpArticles({
      "./articles/zebra.md": "---\ntitle: Zebra\nsummary: z\n---\nZ",
      "./articles/apples.md": "---\ntitle: Apples\nsummary: a\n---\nA",
    });
    expect(articles.map((a) => [a.slug, a.url])).toEqual([
      ["apples", "/help/articles/apples"],
      ["shortcuts", "/help/shortcuts"],
      ["zebra", "/help/articles/zebra"],
    ]);
  });

  it("writes the shortcuts article from the shortcut table", () => {
    const body = shortcutsArticle().body;
    expect(body).toContain("## General");
    expect(body).toMatch(/^- .+: .+$/m);
  });
});

describe("findHelpArticle", () => {
  it("returns a visible article by slug and null otherwise", async () => {
    expect((await findHelpArticle(viewer(), "shortcuts"))?.title).toBe("Keyboard shortcuts");
    expect(await findHelpArticle(viewer(), "no-such-article")).toBeNull();
    expect(await findHelpArticle({ userId: "u1", roles: NONE }, "shortcuts")).toBeNull();
  });
});
