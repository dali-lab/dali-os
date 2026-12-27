import { beforeEach, describe, expect, it, vi } from "vitest";
import type { JourneyContent } from "~/journeys/lib/types";

const state = vi.hoisted(() => ({ draft: null as unknown as JourneyContent }));
const server = vi.hoisted(() => ({
  resolveJourneyViewer: vi.fn(),
  editDraft: vi.fn(),
  createJourney: vi.fn(),
  duplicateJourney: vi.fn(),
  publishJourney: vi.fn(),
  discardDraft: vi.fn(),
  deleteJourney: vi.fn(),
  findDomain: vi.fn(),
  loadJourneyById: vi.fn(),
  listViewerJourneys: vi.fn(),
  loadAccessEntries: vi.fn(),
  addCollaborator: vi.fn(),
  setCollaboratorRole: vi.fn(),
  removeCollaborator: vi.fn(),
}));
const db = vi.hoisted(() => ({
  onboardingJourney: { findUnique: vi.fn(async () => ({ domain: { code: "Fullstack" } })) },
  user: { findFirst: vi.fn() },
}));

const copyImagesIntoDali = vi.hoisted(() =>
  vi.fn(async (urls: string[]) =>
    urls.map((u) => (u.startsWith("https://") ? { url: `/api/upload/raw?key=uploads%2Fdoc-images%2Fslides%2Fcopy-${u.length}` } : { fail: "nope" })),
  ),
);
vi.mock("~/lib/markdown-images.server", () => ({ copyImagesIntoDali }));
vi.mock("~/journeys/lib/journeys.server", () => server);
vi.mock("~/lib/db.server", () => ({ prisma: db }));
vi.mock("~/collab/blocknote-server", () => ({
  markdownToBlocks: vi.fn(async (md: string) => [{ type: "paragraph", content: [{ type: "text", text: md, styles: {} }], children: [] }]),
  blocksToMarkdown: vi.fn(async (blocks: { content?: { text: string }[] }[]) => blocks.map((b) => b.content?.[0]?.text ?? "").join("\n")),
}));

import { JOURNEYS_TOOLS } from "../index";
import { mod } from "~/journeys/lib/__tests__/fixtures";

const request = new Request("http://x");
const ctx = { user: { id: "me" }, scopes: ["mcp:write"], request } as never;
const tool = (name: string) => JOURNEYS_TOOLS.find((t) => t.def.name === name)!;
const call = (name: string, args: Record<string, unknown>) => tool(name).run(ctx, args);

beforeEach(() => {
  vi.clearAllMocks();
  state.draft = { title: "J", description: "", modules: [mod("a"), mod("b", ["a"])] };
  server.resolveJourneyViewer.mockResolvedValue({ id: "me", isCore: false, isInstructor: false, leadDomainIds: [] });
  server.editDraft.mockImplementation(async (_v, id, edit) => {
    state.draft = JSON.parse(JSON.stringify(await edit(state.draft)));
    return { ok: true, draft: { id, ...state.draft }, version: "v2" };
  });
});

describe("registration", () => {
  it("registers each tool once with a scope", () => {
    const names = JOURNEYS_TOOLS.map((t) => t.def.name);
    expect(new Set(names).size).toBe(names.length);
    expect(names).toEqual(expect.arrayContaining(["list_journeys", "get_journey", "manage_journey", "manage_journey_module", "manage_journey_page", "manage_journey_slides", "set_journey_activity", "list_journey_reviews", "get_journey_review", "review_journey_submission", "list_journey_access", "manage_journey_access"]));
    for (const gone of ["set_journey_lab", "set_journey_quiz", "set_journey_studio_lab", "manage_journey_reviews"]) expect(names).not.toContain(gone);
    for (const t of JOURNEYS_TOOLS) expect(t.def.requiredScope).toMatch(/^mcp:(read|write)$/);
    for (const name of ["list_journeys", "get_journey", "list_journey_reviews", "get_journey_review", "list_journey_access"]) {
      expect(tool(name).def.requiredScope).toBe("mcp:read");
    }
  });

  it("refuses callers without journeys turned on", async () => {
    server.resolveJourneyViewer.mockResolvedValue(null);
    await expect(call("list_journeys", {})).rejects.toMatchObject({ status: 403 });
  });
});

describe("list_journeys", () => {
  it("says where the caller can create journeys", async () => {
    server.listViewerJourneys.mockResolvedValue([]);
    expect(await call("list_journeys", {})).toMatchObject({ canCreateIn: "none" });
    server.resolveJourneyViewer.mockResolvedValue({ id: "me", isCore: false, isInstructor: true, leadDomainIds: [] });
    expect(await call("list_journeys", {})).toMatchObject({ canCreateIn: "any domain" });
    server.resolveJourneyViewer.mockResolvedValue({ id: "me", isCore: false, isInstructor: false, leadDomainIds: ["d1"] });
    expect(await call("list_journeys", {})).toMatchObject({ canCreateIn: "the domains you lead" });
  });
});

describe("list_journeys versions", () => {
  const listed = async (over: Record<string, unknown>) => {
    const live = { title: "New", description: "", modules: [mod("a"), mod("b"), mod("c"), mod("d")] };
    const pinned = { title: "Old", description: "", modules: [mod("a"), mod("b"), mod("c")] };
    server.listViewerJourneys.mockResolvedValue([
      { id: "j", domain: { slug: "fullstack" }, role: null, draft: null, published: live, pinned, completed: ["a", "b", "c"], ...over },
    ]);
    return ((await call("list_journeys", {})) as { journeys: Record<string, unknown>[] }).journeys[0];
  };

  it("describes the version a learner is on, the one their progress counts", async () => {
    expect(await listed({})).toMatchObject({ title: "Old", modules: 3, progress: { done: 3, total: 3 } });
  });

  it("describes the live version to an editor", async () => {
    expect(await listed({ role: "owner", draft: state.draft })).toMatchObject({ title: "New", modules: 4 });
  });

  it("ignores the published copy of a Drive deck when it looks for unpublished changes", async () => {
    const withDeck = (deck: object, title = "J") => ({ title, description: "", modules: [mod("a", [], { deck: deck as never })] });
    const published = withDeck({ pageId: "p", title: "Deck", copy: { themeId: "x", slides: [] } });
    const own = { role: "owner", published, pinned: null };
    expect(await listed({ ...own, draft: withDeck({ pageId: "p", title: "Deck" }) })).toMatchObject({ hasUnpublishedChanges: false });
    expect(await listed({ ...own, draft: withDeck({ pageId: "p", title: "Deck" }, "Renamed") })).toMatchObject({ hasUnpublishedChanges: true });
  });
});

describe("get_journey", () => {
  const editorJourney = () => ({
    id: "j",
    domain: { id: "dom", slug: "fullstack", code: "Fullstack", displayName: "Fullstack" },
    role: "owner",
    draft: state.draft,
    published: null,
  });
  type Mods = { id: string; slides: unknown }[];
  const modules = (out: unknown) => (out as { modules: Mods }).modules;

  it("expands every module in full detail by default", async () => {
    server.loadJourneyById.mockResolvedValue(editorJourney());
    const out = await call("get_journey", { journeyId: "j", detail: "full" });
    expect(modules(out).map((m) => Array.isArray(m.slides))).toEqual([true, true]);
  });

  it("expands only the requested module and keeps the rest as outline", async () => {
    server.loadJourneyById.mockResolvedValue(editorJourney());
    const out = await call("get_journey", { journeyId: "j", detail: "full", moduleId: "b" });
    expect(modules(out).map((m) => [m.id, Array.isArray(m.slides)])).toEqual([["a", false], ["b", true]]);
  });

  it("names a linked Drive deck and how many slides its published copy has, without the copy itself", async () => {
    const copy = { themeId: "dali-dark", slides: [{ id: "s1", pos: 0, layoutId: "title", elements: [] }] };
    state.draft = {
      ...state.draft,
      modules: [
        { ...state.draft.modules[0], slides: undefined, deck: { pageId: "p1", title: "Intro deck", copy } },
        { ...state.draft.modules[1], slides: undefined, deck: { pageId: "p2", title: "Setup deck" } },
      ],
    };
    server.loadJourneyById.mockResolvedValue(editorJourney());
    for (const detail of ["outline", "full"]) {
      const out = (await call("get_journey", { journeyId: "j", detail })) as { modules: { driveDeck: unknown }[] };
      expect(out.modules.map((m) => m.driveDeck)).toEqual([
        { pageId: "p1", title: "Intro deck", publishedSlides: 1 },
        { pageId: "p2", title: "Setup deck", publishedSlides: null },
      ]);
      expect(JSON.stringify(out)).not.toContain("dali-dark");
    }
  });

  it("reports no deck for a module without one", async () => {
    server.loadJourneyById.mockResolvedValue(editorJourney());
    const out = (await call("get_journey", { journeyId: "j" })) as { modules: { driveDeck: unknown }[] };
    expect(out.modules.map((m) => m.driveDeck)).toEqual([null, null]);
  });

  it("rejects an unknown module and moduleId without full detail", async () => {
    server.loadJourneyById.mockResolvedValue(editorJourney());
    await expect(call("get_journey", { journeyId: "j", detail: "full", moduleId: "nope" })).rejects.toMatchObject({ status: 404 });
    await expect(call("get_journey", { journeyId: "j", moduleId: "a" })).rejects.toMatchObject({ status: 400 });
  });
});

describe("manage_journey", () => {
  it("creates in a domain and applies the given details", async () => {
    server.findDomain.mockResolvedValue({ id: "dom" });
    server.createJourney.mockResolvedValue({ ok: true, id: "new" });
    const out = (await call("manage_journey", { action: "create", domain: "fullstack", title: "Git basics" })) as Record<string, unknown>;
    expect(server.createJourney).toHaveBeenCalledWith(expect.anything(), "dom", request);
    expect(state.draft.title).toBe("Git basics");
    expect(out).toMatchObject({ ok: true, journeyId: "new", editUrl: "/journeys/fullstack/new/edit" });
  });

  it("maps server refusals to MCP errors", async () => {
    server.findDomain.mockResolvedValue({ id: "dom" });
    server.createJourney.mockResolvedValue({ ok: false, status: 403, error: "No" });
    await expect(call("manage_journey", { action: "create", domain: "fullstack" })).rejects.toMatchObject({ status: 403 });
  });

  it("won't publish while issues remain", async () => {
    server.loadJourneyById.mockResolvedValue({ id: "j", draft: { title: "", description: "", modules: [] }, version: "v1" });
    await expect(call("manage_journey", { action: "publish", journeyId: "j" })).rejects.toThrow(/Fix these before publishing/);
    expect(server.publishJourney).not.toHaveBeenCalled();
  });

  it("publishes the current draft at its version", async () => {
    server.loadJourneyById.mockResolvedValue({ id: "j", draft: state.draft, version: "v1" });
    server.publishJourney.mockResolvedValue({ ok: true, version: "v2" });
    await call("manage_journey", { action: "publish", journeyId: "j" });
    expect(server.publishJourney).toHaveBeenCalledWith(expect.anything(), "j", state.draft, "v1", request);
  });

  it("duplicates a journey and links the copy", async () => {
    server.duplicateJourney.mockResolvedValue({ ok: true, id: "copy" });
    const out = (await call("manage_journey", { action: "duplicate", journeyId: "src" })) as Record<string, unknown>;
    expect(server.duplicateJourney).toHaveBeenCalledWith(expect.anything(), "src", request);
    expect(server.editDraft).not.toHaveBeenCalled();
    expect(out).toMatchObject({ ok: true, journeyId: "copy", copiedFromId: "src", editUrl: "/journeys/fullstack/copy/edit" });
  });

  it("renames the copy when given a title", async () => {
    server.duplicateJourney.mockResolvedValue({ ok: true, id: "copy" });
    await call("manage_journey", { action: "duplicate", journeyId: "src", title: "Miniseries 26W" });
    expect(server.editDraft).toHaveBeenCalledWith(expect.anything(), "copy", expect.any(Function));
    expect(state.draft.title).toBe("Miniseries 26W");
  });

  it("passes duplicate refusals through", async () => {
    server.duplicateJourney.mockResolvedValue({ ok: false, status: 403, error: "No" });
    await expect(call("manage_journey", { action: "duplicate", journeyId: "src" })).rejects.toMatchObject({ status: 403 });
    await expect(call("manage_journey", { action: "duplicate" })).rejects.toMatchObject({ status: 400 });
  });

  it("requires per-action fields", async () => {
    await expect(call("manage_journey", { action: "update" })).rejects.toMatchObject({ status: 400 });
  });
});

describe("manage_journey_module", () => {
  it("adds a module after another and returns its id", async () => {
    const out = (await call("manage_journey_module", { action: "create", journeyId: "j", afterModuleId: "b", title: "C" })) as { moduleId: string };
    const added = state.draft.modules.find((m) => m.id === out.moduleId)!;
    expect(added).toMatchObject({ title: "C", dependsOn: ["b"] });
  });

  it("sets prerequisites and refuses loops", async () => {
    await call("manage_journey_module", { action: "set_prerequisites", journeyId: "j", moduleId: "b", dependsOn: [] });
    expect(state.draft.modules[1].dependsOn).toEqual([]);
    await expect(
      call("manage_journey_module", { action: "set_prerequisites", journeyId: "j", moduleId: "a", dependsOn: ["b", "b"] }),
    ).resolves.toBeTruthy();
    await expect(call("manage_journey_module", { action: "set_prerequisites", journeyId: "j", moduleId: "b", dependsOn: ["a"] })).rejects.toThrow(/loop/);
  });

  it("deletes a module and reports unknown ones", async () => {
    await call("manage_journey_module", { action: "delete", journeyId: "j", moduleId: "a" });
    expect(state.draft.modules.map((m) => m.id)).toEqual(["b"]);
    expect(state.draft.modules[0].dependsOn).toEqual([]);
    await expect(call("manage_journey_module", { action: "delete", journeyId: "j", moduleId: "zz" })).rejects.toMatchObject({ status: 404 });
  });

  it("reports what still blocks publishing after a save", async () => {
    const out = (await call("manage_journey_module", { action: "update", journeyId: "j", moduleId: "a", title: "" })) as { publishIssues: string[] };
    expect(out.publishIssues).toContain("A module is missing a title.");
  });
});

describe("manage_journey_page", () => {
  it("adds, rewrites and moves pages with Markdown bodies", async () => {
    const out = (await call("manage_journey_page", { action: "create", journeyId: "j", moduleId: "a", title: "Intro", markdown: "Hello", index: 0 })) as { pageId: string };
    const pages = () => state.draft.modules[0].pages;
    expect(pages()[0]).toMatchObject({ id: out.pageId, title: "Intro" });
    expect(JSON.stringify(pages()[0].content)).toContain("Hello");
    await call("manage_journey_page", { action: "update", journeyId: "j", moduleId: "a", pageId: out.pageId, markdown: "Bye" });
    expect(JSON.stringify(pages()[0].content)).toContain("Bye");
    expect(pages()[0].title).toBe("Intro");
    await call("manage_journey_page", { action: "move", journeyId: "j", moduleId: "a", pageId: out.pageId, toIndex: 5 });
    expect(pages()[1].id).toBe(out.pageId);
  });
});

describe("manage_journey_slides", () => {
  it("replaces the deck and removes it when empty", async () => {
    await call("manage_journey_slides", { action: "set", journeyId: "j", moduleId: "a", slides: [{ layout: "title", title: "Hi" }, { layout: "content", title: "Points", bodyMarkdown: "- one" }] });
    expect(state.draft.modules[0].slides?.map((s) => s.layout)).toEqual(["title", "content"]);
    await call("manage_journey_slides", { action: "set", journeyId: "j", moduleId: "a", slides: [] });
    expect(state.draft.modules[0].slides).toBeUndefined();
  });

  it("updates only the given fields of a slide", async () => {
    await call("manage_journey_slides", { action: "set", journeyId: "j", moduleId: "a", slides: [{ layout: "split", title: "T", imageUrl: "/a.jpg", imageAlt: "A" }] });
    const id = state.draft.modules[0].slides![0].id;
    await call("manage_journey_slides", { action: "update", journeyId: "j", moduleId: "a", slideId: id, slide: { imageAlt: "Better" } });
    expect(state.draft.modules[0].slides![0]).toMatchObject({ id, title: "T", image: { src: "/a.jpg", alt: "Better" } });
  });

  it("copies an image link into DALI storage and keeps the link when the copy fails", async () => {
    const google = "https://docs.google.com/presentation/d/abc/export/png?pageid=g1";
    await call("manage_journey_slides", {
      action: "set",
      journeyId: "j",
      moduleId: "a",
      slides: [
        { layout: "image", title: "", imageUrl: google, imageAlt: "Intro" },
        { layout: "image", title: "", imageUrl: "/local.png", imageAlt: "Local" },
      ],
    });
    expect(copyImagesIntoDali).toHaveBeenCalledWith([google], { uploadPrefix: "uploads/doc-images/slides/" });
    const [first, second] = state.draft.modules[0].slides!;
    expect(first!.image).toEqual({ src: `/api/upload/raw?key=uploads%2Fdoc-images%2Fslides%2Fcopy-${google.length}`, alt: "Intro" });
    expect(second!.image).toEqual({ src: "/local.png", alt: "Local" });

    copyImagesIntoDali.mockClear();
    await call("manage_journey_slides", { action: "update", journeyId: "j", moduleId: "a", slideId: first!.id, slide: { imageAlt: "Better" } });
    expect(copyImagesIntoDali).not.toHaveBeenCalled();
  });
});

describe("set_journey_activity code_lab", () => {
  it("needs an index.html", async () => {
    await expect(call("set_journey_activity", { activity: "code_lab", journeyId: "j", moduleId: "a", codeLab: { title: "L", files: { "a.js": "" }, steps: [] } })).rejects.toThrow(/index.html/);
  });

  it("gives steps ids and can remove the lab", async () => {
    await call("set_journey_activity", { activity: "code_lab", journeyId: "j", moduleId: "a", codeLab: { title: "L", files: { "index.html": "<h1>x</h1>" }, steps: [{ title: "S", check: "true" }] } });
    expect(state.draft.modules[0].lab?.steps[0]).toMatchObject({ title: "S", check: "true", instructions: "" });
    expect(state.draft.modules[0].lab?.steps[0].id).toMatch(/^step-/);
    await call("set_journey_activity", { activity: "code_lab", journeyId: "j", moduleId: "a", remove: true });
    expect(state.draft.modules[0].lab).toBeUndefined();
  });
});

describe("set_journey_activity quiz", () => {
  it("turns option strings and a correct index into a quiz", async () => {
    await call("set_journey_activity", {
      activity: "quiz",
      journeyId: "j",
      moduleId: "a",
      quiz: { title: "Q", questions: [{ type: "multiple-choice", prompt: "2+2?", options: ["3", "4"], correctOption: 1 }, { type: "short-answer", prompt: "Why?" }] },
    });
    const [mc, sa] = state.draft.modules[0].quiz!.questions;
    expect(mc.type === "multiple-choice" && mc.options.find((o) => o.id === mc.correctOptionId)?.text).toBe("4");
    expect(sa).toMatchObject({ type: "short-answer", acceptedAnswers: [""] });
    expect(state.draft.modules[0].quiz!.passingScore).toBe(80);
  });

  it("rejects a correct index outside the options, and too few options", async () => {
    const q = (extra: object) => call("set_journey_activity", { activity: "quiz", journeyId: "j", moduleId: "a", quiz: { title: "Q", questions: [{ type: "multiple-choice", prompt: "?", ...extra }] } });
    await expect(q({ options: ["a", "b"], correctOption: 2 })).rejects.toThrow(/correctOption/);
    await expect(q({ options: ["a"], correctOption: 0 })).rejects.toThrow(/two options/);
  });
});

describe("set_journey_activity", () => {
  it("needs the activity's content or remove", async () => {
    await expect(call("set_journey_activity", { activity: "quiz", journeyId: "j", moduleId: "a", codeLab: {} })).rejects.toThrow(/Pass quiz, or remove: true/);
    expect(server.editDraft).not.toHaveBeenCalled();
  });

  it("removes only the chosen activity", async () => {
    await call("set_journey_activity", { activity: "quiz", journeyId: "j", moduleId: "a", quiz: { title: "Q", questions: [] } });
    await call("set_journey_activity", { activity: "code_lab", journeyId: "j", moduleId: "a", codeLab: { title: "L", files: { "index.html": "" }, steps: [] } });
    await call("set_journey_activity", { activity: "quiz", journeyId: "j", moduleId: "a", remove: true });
    expect(state.draft.modules[0].quiz).toBeUndefined();
    expect(state.draft.modules[0].lab).toMatchObject({ title: "L" });
  });

  it("sets a studio lab and keeps one lab per module", async () => {
    await call("set_journey_activity", { activity: "studio_lab", journeyId: "j", moduleId: "a", studioLab: { kind: "document", title: "Ticket", criteria: [] } });
    expect(state.draft.modules[0].studio).toMatchObject({ kind: "document", title: "Ticket" });
    await expect(
      call("set_journey_activity", { activity: "code_lab", journeyId: "j", moduleId: "a", codeLab: { title: "L", files: { "index.html": "" }, steps: [] } }),
    ).rejects.toThrow(/set_journey_activity \(activity studio_lab, remove: true\)/);
  });

  it("offers each activity's schema in its own field", () => {
    const props = tool("set_journey_activity").def.inputSchema.properties as Record<string, { enum?: string[] }>;
    expect(props.activity.enum).toEqual(["code_lab", "studio_lab", "quiz"]);
    for (const field of ["codeLab", "studioLab", "quiz"]) expect(props[field]).toBeDefined();
    expect(tool("set_journey_activity").def.inputSchema.required).toEqual(["activity", "journeyId", "moduleId"]);
  });
});

describe("journey create action", () => {
  it("uses create, not add, for modules, pages and slides", () => {
    for (const name of ["manage_journey_module", "manage_journey_page", "manage_journey_slides"]) {
      const actions = (tool(name).def.inputSchema.properties as Record<string, { enum?: string[] }>).action.enum;
      expect(actions).toContain("create");
      expect(actions).not.toContain("add");
    }
  });

  it("keeps the activity rules in the field descriptions, not the tool description", () => {
    const def = tool("set_journey_activity").def;
    const props = def.inputSchema.properties as Record<string, { description?: string }>;
    expect(def.description.length).toBeLessThan(500);
    expect(props.codeLab.description).toContain("index.html");
    expect(props.studioLab.description).toContain("item-count");
    expect(props.quiz.description).toContain("passingScore");
  });
});

describe("list_journey_access", () => {
  it("lists people without changing access", async () => {
    server.loadAccessEntries.mockResolvedValue([{ id: "j", title: "J", role: "editor", people: [{ id: "u2", name: "Ana", email: "ana@x", role: "owner" }] }]);
    const out = await call("list_journey_access", { journeyId: "j" });
    expect(out).toEqual({ journeyId: "j", title: "J", yourRole: "editor", people: [{ userId: "u2", name: "Ana", email: "ana@x", role: "owner" }] });
    expect(server.addCollaborator).not.toHaveBeenCalled();
    expect(server.removeCollaborator).not.toHaveBeenCalled();
    expect(server.setCollaboratorRole).not.toHaveBeenCalled();
  });

  it("reports a journey the caller can't see", async () => {
    server.loadAccessEntries.mockResolvedValue([]);
    await expect(call("list_journey_access", { journeyId: "j" })).rejects.toMatchObject({ status: 404 });
  });
});

describe("manage_journey_access", () => {
  it("no longer offers list", () => {
    const props = tool("manage_journey_access").def.inputSchema.properties as Record<string, { enum?: string[] }>;
    expect(props.action.enum).toEqual(["add", "set_role", "remove"]);
  });

  it("adds by email and returns the people with access", async () => {
    db.user.findFirst.mockResolvedValue({ id: "u2" });
    server.addCollaborator.mockResolvedValue({ ok: true });
    server.loadAccessEntries.mockResolvedValue([{ id: "j", title: "J", role: "owner", people: [{ id: "u2", name: "Ana", email: "ana@x", role: "editor" }] }]);
    const out = await call("manage_journey_access", { action: "add", journeyId: "j", email: "Ana@X", role: "editor" });
    expect(db.user.findFirst.mock.calls[0][0].where.OR[0]).toEqual({ daliEmail: "ana@x" });
    expect(server.addCollaborator).toHaveBeenCalledWith(expect.anything(), "j", "u2", "editor", request);
    expect(out).toMatchObject({ people: [{ userId: "u2", role: "editor" }] });
  });

  it("reports an unknown email", async () => {
    db.user.findFirst.mockResolvedValue(null);
    await expect(call("manage_journey_access", { action: "remove", journeyId: "j", email: "nobody@x" })).rejects.toMatchObject({ status: 404 });
  });
});
