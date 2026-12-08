import { describe, expect, it } from "vitest";
import { parseQuestionList } from "~/lib/starter-questions";
import {
  bestArticleFor,
  FALLBACK_STARTERS,
  pickStarters,
  topicLabel,
  type StarterAudience,
  type StarterIndex,
} from "../starters";

const index = (over: Partial<StarterIndex> = {}): StarterIndex => ({
  audience: "member",
  articles: [
    { slug: "rooms", title: "Rooms", paths: ["/rooms", "/admin/rooms"], questions: ["Book weekly?", "Move a started booking?"] },
    { slug: "projects", title: "Projects", paths: ["/projects", "/projects/:id"], questions: ["Find a project?"] },
    { slug: "tasks", title: "Tasks and the project board", paths: ["/projects/:id/board"], questions: ["Archive tasks?"] },
    { slug: "getting-started", title: "Getting started", paths: ["/", "/projects"], questions: ["What is Home?"] },
    { slug: "no-questions", title: "Silent", paths: ["/silent"], questions: [] },
    { slug: "core-tools", title: "Core tools", paths: ["/core"], questions: ["Send an announcement?"] },
  ],
  docs: [{ slug: "building/overview", title: "Overview", questions: ["First call?"] }],
  ...over,
});

describe("parseQuestionList", () => {
  it("reads a JSON list of strings, trimmed, and treats a missing value as none", () => {
    expect(parseQuestionList(' [" How do I? ", "What\'s this, then?"]')).toEqual(["How do I?", "What's this, then?"]);
    expect(parseQuestionList(undefined)).toEqual([]);
    expect(parseQuestionList("  ")).toEqual([]);
  });

  it.each(["nope", '"one"', "[1]", '["ok", ""]', "{}"])("rejects %s", (raw) => {
    expect(parseQuestionList(raw)).toBeNull();
  });
});

describe("topicLabel", () => {
  it.each([
    ["rooms", "Rooms", "rooms"],
    ["getting-started", "Getting started", "getting started"],
    ["admin", "Admin area", "admin area"],
    ["core-tools", "Core tools", "Core tools"],
    ["ce-compliance", "CE compliance", "CE compliance"],
    ["powerpoint-slides", "PowerPoint and slide decks", "PowerPoint and slide decks"],
    ["building/http-api", "HTTP API", "HTTP API"],
    ["ai-assistants", "Connect an AI assistant", "connecting an AI assistant"],
    ["refer-a-partner", "Refer a partner", "referring a partner"],
    ["contributing/how-to/add-a-job", "Add a job", "adding a job"],
  ])("%s", (slug, title, label) => {
    expect(topicLabel(slug, title)).toBe(label);
  });
});

describe("bestArticleFor", () => {
  const { articles } = index();

  it("prefers the longest matching path", () => {
    expect(bestArticleFor("/projects/p1/board", articles)?.slug).toBe("tasks");
    expect(bestArticleFor("/projects/p1", articles)?.slug).toBe("projects");
    expect(bestArticleFor("/rooms", articles)?.slug).toBe("rooms");
  });

  it("matches a path's prefix on whole segments only", () => {
    expect(bestArticleFor("/rooms/2026-12-05", articles)?.slug).toBe("rooms");
    expect(bestArticleFor("/roomsful", articles)).toBeNull();
    expect(bestArticleFor("/projects-archive", articles)).toBeNull();
  });

  it("matches the root path only at the root", () => {
    expect(bestArticleFor("/", articles)?.slug).toBe("getting-started");
    expect(bestArticleFor("/somewhere-else", articles)).toBeNull();
  });

  it("skips articles without questions", () => {
    expect(bestArticleFor("/silent", articles)).toBeNull();
  });

  it("breaks a tie toward the article that lists the path first, then the one with fewer paths", () => {
    const tie = [
      { slug: "b", title: "B", paths: ["/x", "/y/:id"], questions: ["q?"] },
      { slug: "a", title: "A", paths: ["/y/:id"], questions: ["q?"] },
    ];
    expect(bestArticleFor("/y/1", tie)?.slug).toBe("a");
  });
});

describe("pickStarters", () => {
  it("uses the article's own questions on a help article", () => {
    expect(pickStarters("/help/articles/rooms", index())).toEqual({
      page: { path: "/help/articles/rooms", articleSlug: "rooms", title: "Rooms" },
      reading: "Rooms",
      topic: "rooms",
      questions: ["Book weekly?", "Move a started booking?"],
      also: FALLBACK_STARTERS.member.also,
    });
  });

  it("uses a docs page's questions and reads it as a docs/ slug", () => {
    const s = pickStarters("/docs/building/overview", index());
    expect(s.page).toEqual({ path: "/docs/building/overview", articleSlug: "docs/building/overview", title: "Overview" });
    expect(s.questions).toEqual(["First call?"]);
    expect(s.topic).toBe("overview");
  });

  it("falls back for a help article or docs page that isn't in the index", () => {
    expect(pickStarters("/help/articles/secret", index())).toMatchObject({ reading: null, page: { path: "/help/articles/secret" } });
    expect(pickStarters("/docs/building/overview", index({ docs: [] })).reading).toBeNull();
    expect(pickStarters("/help/articles/no-questions", index()).reading).toBeNull();
  });

  it("picks the best article for an app page and keeps only three questions", () => {
    const many = index({
      articles: [{ slug: "rooms", title: "Rooms", paths: ["/rooms"], questions: ["a?", "b?", "c?", "d?"] }],
    });
    const s = pickStarters("/rooms", many);
    expect(s.page).toEqual({ path: "/rooms", articleSlug: "rooms", title: "Rooms" });
    expect(s.questions).toEqual(["a?", "b?", "c?"]);
  });

  it("never offers an article that isn't in the viewer's index", () => {
    const s = pickStarters("/core", index({ articles: index().articles.filter((a) => a.slug !== "core-tools") }));
    expect(s.reading).toBeNull();
    expect(s.questions).toEqual(FALLBACK_STARTERS.member.questions);
  });

  it.each<[StarterAudience]>([["member"], ["new"], ["core"], ["alumni"]])("falls back to the %s list off any article", (audience) => {
    const s = pickStarters("/nowhere", index({ audience }));
    expect(s).toEqual({
      page: { path: "/nowhere" },
      reading: null,
      topic: null,
      questions: FALLBACK_STARTERS[audience].questions,
      also: null,
    });
  });

  it("falls back to the member list while the index is loading", () => {
    expect(pickStarters("/rooms", null).questions).toEqual(FALLBACK_STARTERS.member.questions);
  });

  it("gives every audience three plain questions and an also question", () => {
    for (const [audience, set] of Object.entries(FALLBACK_STARTERS)) {
      expect(set.questions, audience).toHaveLength(3);
      for (const q of [...set.questions, set.also]) {
        expect(q, audience).toMatch(/\?$/);
        expect(q, audience).not.toMatch(/—/);
      }
    }
  });
});
