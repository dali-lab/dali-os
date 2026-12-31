import { describe, it, expect, beforeEach, vi } from "vitest";

vi.mock("~/lib/db.server");
vi.mock("~/lib/events/emit.server", async (orig) => ({
  ...(await orig<typeof import("~/lib/events/emit.server")>()),
  emit: vi.fn().mockResolvedValue(undefined),
}));
vi.mock("~/lib/roles", async (orig) => {
  const real = await orig<typeof import("~/lib/roles")>();
  return { ...real, isCore: vi.fn(), isLabMentor: vi.fn() };
});
vi.mock("~/collab/legacy/pm-to-blocknote", () => ({
  ensureBlocks: (v: unknown) => v ?? [],
}));
vi.mock("~/collab/write", () => ({ replaceCollabDocContent: vi.fn() }));
vi.mock("~/collab/read", () => ({ readDocAsBlocks: vi.fn() }));
vi.mock("~/lib/pageAccess.server", () => ({ getPageAccess: vi.fn() }));
vi.mock("~/mentorship/lib/pair-notebook.server", () => ({
  ensureMentorNotePage: vi.fn(),
  archiveMentorNotePage: vi.fn(),
}));
vi.mock("~/collab/blocknote-server", () => ({
  markdownToBlocks: vi.fn(async () => [{ type: "paragraph" }]),
}));
// Stub the registry so the BY_NAME map side-effect doesn't pull in every
// tool module. We only need the error classes here.
vi.mock("~/mcp/registry", () => {
  class McpError extends Error {
    status: number;
    constructor(message: string, status = 400) {
      super(message);
      this.name = "McpError";
      this.status = status;
    }
  }
  class McpForbiddenError extends McpError {
    constructor(message = "Forbidden") { super(message, 403); this.name = "McpForbiddenError"; }
  }
  class McpNotFoundError extends McpError {
    constructor(message = "Not found") { super(message, 404); this.name = "McpNotFoundError"; }
  }
  class McpInvalidError extends McpError {
    constructor(message = "Invalid params") { super(message, 400); this.name = "McpInvalidError"; }
  }
  function requireForAction(action: string, args: Record<string, unknown>, spec: Record<string, string[]>) {
    const required = spec[action];
    if (!required) throw new McpInvalidError(`Unknown action '${action}'. Expected one of: ${Object.keys(spec).join(", ")}`);
    const missing = required.filter((k) => args[k] === undefined || args[k] === null);
    if (missing.length) throw new McpInvalidError(`action '${action}' requires: ${missing.join(", ")}`);
  }
  return { McpError, McpForbiddenError, McpNotFoundError, McpInvalidError, requireForAction, REGISTRY_TOOLS: [], findRegistryTool: () => undefined, registryToolDefs: () => [] };
});

import { prisma } from "~/lib/db.server";
import { isCore, isLabMentor } from "~/lib/roles";
import { emit } from "~/lib/events/emit.server";

import {
  runListMentorNotes,
  LIST_MENTOR_NOTES_TOOL,
} from "~/mcp/tools/mentorship/list-mentor-notes";
import {
  runGetMentorNote,
  GET_MENTOR_NOTE_TOOL,
} from "~/mcp/tools/mentorship/get-mentor-note";
import {
  runListMentorshipPairs,
  LIST_MENTORSHIP_PAIRS_TOOL,
} from "~/mcp/tools/mentorship/list-mentorship-pairs";
import {
  runListMentorNoteTemplates,
  LIST_MENTOR_NOTE_TEMPLATES_TOOL,
} from "~/mcp/tools/mentorship/list-mentor-note-templates";
import {
  runManageMentorNote,
  MANAGE_MENTOR_NOTE_TOOL,
} from "~/mcp/tools/mentorship/manage-mentor-note";
import {
  runManageMentorshipPair,
  MANAGE_MENTORSHIP_PAIR_TOOL,
} from "~/mcp/tools/mentorship/manage-mentorship-pair";
import {
  runManageMentorNoteTemplate,
  MANAGE_MENTOR_NOTE_TEMPLATE_TOOL,
} from "~/mcp/tools/mentorship/manage-mentor-note-template";
import { replaceCollabDocContent } from "~/collab/write";
import { readDocAsBlocks } from "~/collab/read";
import { getPageAccess } from "~/lib/pageAccess.server";
import { archiveMentorNotePage, ensureMentorNotePage } from "~/mentorship/lib/pair-notebook.server";
import { markdownToBlocks } from "~/collab/blocknote-server";

type MockFn = ReturnType<typeof vi.fn>;
type ModelMock = Record<string, MockFn>;

const mockPrisma = prisma as unknown as {
  mentorNote: ModelMock;
  mentorNoteTemplate: ModelMock;
  mentorshipPair: ModelMock;
  project: ModelMock;
  term: ModelMock;
  domain: ModelMock;
  $transaction: MockFn;
};

const ME = "mentor-user";
const MENTEE = "mentee-user";
const NOTE_ID = "note-1";
const PAIR_ID = "pair-1";
const TEMPLATE_ID = "tpl-1";

const BASE_NOTE = {
  id: NOTE_ID,
  mentorId: ME,
  menteeId: MENTEE,
  projectId: "proj-1",
  termId: "term-1",
  domainId: "dom-1",
  weekOf: new Date("2026-08-04"),
  vibe: null,
  updatedAt: new Date("2026-08-04"),
  mentor: { id: ME, firstName: "Alice", lastName: "Mentor" },
  mentee: { id: MENTEE, firstName: "Bob", lastName: "Mentee" },
};

beforeEach(() => {
  vi.clearAllMocks();
  mockPrisma.$transaction.mockImplementation(async (fn: (tx: unknown) => Promise<unknown>) => fn(prisma));
  // Default: caller is a lab mentor (not Core)
  vi.mocked(isCore).mockResolvedValue(false);
  vi.mocked(isLabMentor).mockResolvedValue(true);
  mockPrisma.mentorshipPair.findMany.mockResolvedValue([]);
  mockPrisma.project.findMany.mockResolvedValue([]);
  mockPrisma.term.findMany.mockResolvedValue([]);
  mockPrisma.domain.findMany.mockResolvedValue([]);
});

// ─── Scope tags ─────────────────────────────────────────────────────────────

describe("tool scopes", () => {
  it("reads are mcp:read", () => {
    expect(LIST_MENTOR_NOTES_TOOL.requiredScope).toBe("mcp:read");
    expect(GET_MENTOR_NOTE_TOOL.requiredScope).toBe("mcp:read");
    expect(LIST_MENTORSHIP_PAIRS_TOOL.requiredScope).toBe("mcp:read");
    expect(LIST_MENTOR_NOTE_TEMPLATES_TOOL.requiredScope).toBe("mcp:read");
  });
  it("writes are mcp:write", () => {
    expect(MANAGE_MENTOR_NOTE_TOOL.requiredScope).toBe("mcp:write");
    expect(MANAGE_MENTORSHIP_PAIR_TOOL.requiredScope).toBe("mcp:write");
  });
  it("template management is mcp:admin", () => {
    expect(MANAGE_MENTOR_NOTE_TEMPLATE_TOOL.requiredScope).toBe("mcp:admin");
  });
});

// ─── Mentee-forbidden paths ──────────────────────────────────────────────────

describe("mentee visibility gate", () => {
  beforeEach(() => {
    vi.mocked(isLabMentor).mockResolvedValue(false);
    vi.mocked(isCore).mockResolvedValue(false);
  });

  it("list_mentor_notes forbids non-mentor non-Core", async () => {
    await expect(runListMentorNotes(MENTEE, {})).rejects.toMatchObject({ status: 403 });
  });

  it("get_mentor_note forbids non-mentor non-Core at the area gate", async () => {
    await expect(runGetMentorNote(MENTEE, { id: NOTE_ID })).rejects.toMatchObject({ status: 403 });
  });

  it("list_mentorship_pairs forbids non-mentor non-Core", async () => {
    await expect(runListMentorshipPairs(MENTEE, {})).rejects.toMatchObject({ status: 403 });
  });

  it("list_mentor_note_templates forbids non-mentor non-Core", async () => {
    await expect(runListMentorNoteTemplates(MENTEE)).rejects.toMatchObject({ status: 403 });
  });

  it("manage_mentor_note forbids non-mentor non-Core", async () => {
    await expect(
      runManageMentorNote(MENTEE, {
        action: "upsert",
        menteeId: "x",
        projectId: "p",
        termId: "t",
        domainId: "d",
        weekOf: "2026-08-04",
      }),
    ).rejects.toMatchObject({ status: 403 });
  });
});

// ─── list_mentor_notes happy path ────────────────────────────────────────────

describe("list_mentor_notes", () => {
  it("returns notes with denormalized labels for a lab mentor", async () => {
    mockPrisma.mentorNote.findMany.mockResolvedValue([
      {
        ...BASE_NOTE,
      },
    ]);
    mockPrisma.project.findMany.mockResolvedValue([{ id: "proj-1", name: "DALI OS" }]);
    mockPrisma.term.findMany.mockResolvedValue([{ id: "term-1", code: "26S" }]);
    mockPrisma.domain.findMany.mockResolvedValue([
      { id: "dom-1", code: "FS", displayName: "Fullstack" },
    ]);

    const out = (await runListMentorNotes(ME, {})) as { notes: unknown[] };
    expect(out.notes).toHaveLength(1);
    expect(out.notes[0]).toMatchObject({
      id: NOTE_ID,
      mentor: { id: ME },
      mentee: { id: MENTEE },
      project: { name: "DALI OS" },
      term: { code: "26S" },
      domain: { displayName: "Fullstack" },
    });
  });

  it("orders on (weekOf, id) desc, never updatedAt, and walks pages with the cursor", async () => {
    const note = (id: string, weekOf: string) => ({ ...BASE_NOTE, id, weekOf: new Date(weekOf) });
    mockPrisma.mentorNote.findMany.mockResolvedValueOnce([
      note("n3", "2026-08-11"),
      note("n2", "2026-08-04"),
      note("n1", "2026-08-04"),
    ]);
    const first = (await runListMentorNotes(ME, { limit: 2 })) as any;
    expect(mockPrisma.mentorNote.findMany.mock.calls[0][0].orderBy).toEqual([
      { weekOf: "desc" },
      { id: "desc" },
    ]);
    expect(first.notes.map((n: any) => n.id)).toEqual(["n3", "n2"]);
    expect(first.page.hasMore).toBe(true);

    mockPrisma.mentorNote.findMany.mockResolvedValueOnce([note("n1", "2026-08-04")]);
    const second = (await runListMentorNotes(ME, { limit: 2, cursor: first.page.nextCursor })) as any;
    const where = mockPrisma.mentorNote.findMany.mock.calls[1][0].where.AND[2];
    expect(JSON.stringify(where)).toContain("n2");
    expect(mockPrisma.mentorNote.findMany.mock.calls[1][0].take).toBe(3);
    expect(second.notes.map((n: any) => n.id)).toEqual(["n1"]);
    expect(second.page).toMatchObject({ hasMore: false, nextCursor: null });
  });

  it("no longer caps silently at 200", async () => {
    mockPrisma.mentorNote.findMany.mockResolvedValue([]);
    await runListMentorNotes(ME, { limit: 200 });
    expect(mockPrisma.mentorNote.findMany.mock.calls[0][0].take).toBe(201);
  });
});

// ─── get_mentor_note happy path ───────────────────────────────────────────────

describe("get_mentor_note", () => {
  it("returns full note content for the note's author", async () => {
    mockPrisma.mentorNote.findUnique.mockResolvedValue(BASE_NOTE);
    mockPrisma.project.findUnique.mockResolvedValue({ id: "proj-1", name: "DALI OS" });
    mockPrisma.term.findUnique.mockResolvedValue({ id: "term-1", code: "26S" });
    mockPrisma.domain.findUnique.mockResolvedValue({
      id: "dom-1",
      code: "FS",
      displayName: "Fullstack",
    });

    const out = (await runGetMentorNote(ME, { id: NOTE_ID })) as Record<string, unknown>;
    expect(out.id).toBe(NOTE_ID);
    expect(out.contentJson).toBeDefined();
    expect(out.vibe).toBeNull();
  });

  it("lets any lab mentor read a note they didn't author, even in another domain", async () => {
    // Different mentor, different domain — all lab mentors can now see it.
    mockPrisma.mentorNote.findUnique.mockResolvedValue({
      ...BASE_NOTE,
      mentorId: "other-mentor",
      domainId: "dom-99",
    });
    mockPrisma.project.findUnique.mockResolvedValue({ id: "proj-1", name: "DALI OS" });
    mockPrisma.term.findUnique.mockResolvedValue({ id: "term-1", code: "26S" });
    mockPrisma.domain.findUnique.mockResolvedValue({
      id: "dom-99",
      code: "ML",
      displayName: "Machine Learning",
    });

    const out = (await runGetMentorNote(ME, { id: NOTE_ID })) as Record<string, unknown>;
    expect(out.id).toBe(NOTE_ID);
  });

  it("returns 404 for missing note", async () => {
    mockPrisma.mentorNote.findUnique.mockResolvedValue(null);
    await expect(runGetMentorNote(ME, { id: "nope" })).rejects.toMatchObject({ status: 404 });
  });

  it("reads the body from the page's room", async () => {
    const roomBlocks = [{ type: "paragraph", content: "from the room" }];
    mockPrisma.mentorNote.findUnique.mockResolvedValue({
      ...BASE_NOTE,
      pageId: "page-1",
    });
    vi.mocked(getPageAccess).mockResolvedValue({ canView: true, canEdit: false, canComment: false });
    vi.mocked(readDocAsBlocks).mockResolvedValue(roomBlocks as never);

    const out = (await runGetMentorNote(ME, { id: NOTE_ID })) as Record<string, unknown>;

    expect(readDocAsBlocks).toHaveBeenCalledWith("doc:page-1:body");
    expect(out.contentJson).toEqual(roomBlocks);
  });

  it("reads an empty body while the note has no page, never selecting contentJson", async () => {
    mockPrisma.mentorNote.findUnique.mockResolvedValue({ ...BASE_NOTE, pageId: null });

    const out = (await runGetMentorNote(ME, { id: NOTE_ID })) as Record<string, unknown>;

    expect(readDocAsBlocks).not.toHaveBeenCalled();
    expect(out.contentJson).toEqual([]);
    expect(mockPrisma.mentorNote.findUnique.mock.calls[0][0].select).not.toHaveProperty("contentJson");
  });

  it("forbids a caller the note's page does not admit", async () => {
    mockPrisma.mentorNote.findUnique.mockResolvedValue({ ...BASE_NOTE, pageId: "page-1" });
    vi.mocked(getPageAccess).mockResolvedValue({ canView: false, canEdit: false, canComment: false });

    await expect(runGetMentorNote(ME, { id: NOTE_ID })).rejects.toMatchObject({ status: 403 });
    expect(readDocAsBlocks).not.toHaveBeenCalled();
  });
});

// ─── list_mentorship_pairs happy path ────────────────────────────────────────

describe("list_mentorship_pairs", () => {
  it("returns pairs for a lab mentor", async () => {
    mockPrisma.mentorshipPair.findMany.mockResolvedValue([
      {
        id: PAIR_ID,
        projectId: "proj-1",
        termId: "term-1",
        domainId: "dom-1",
        mentor: { id: ME, firstName: "Alice", lastName: "Mentor" },
        mentee: { id: MENTEE, firstName: "Bob", lastName: "Mentee" },
      },
    ]);
    mockPrisma.project.findMany.mockResolvedValue([{ id: "proj-1", name: "DALI OS" }]);
    mockPrisma.term.findMany.mockResolvedValue([{ id: "term-1", code: "26S" }]);
    mockPrisma.domain.findMany.mockResolvedValue([
      { id: "dom-1", code: "FS", displayName: "Fullstack" },
    ]);

    const out = (await runListMentorshipPairs(ME, {})) as { pairs: unknown[] };
    expect(out.pairs).toHaveLength(1);
    expect(out.pairs[0]).toMatchObject({ id: PAIR_ID, mentor: { id: ME } });
  });

  it("orders on (termId, id) and walks pages with the cursor instead of a silent 500 cap", async () => {
    const pair = (id: string, termId: string) => ({
      id,
      projectId: "proj-1",
      termId,
      domainId: "dom-1",
      mentor: { id: ME, firstName: "Alice", lastName: "Mentor" },
      mentee: { id: MENTEE, firstName: "Bob", lastName: "Mentee" },
    });
    mockPrisma.mentorshipPair.findMany.mockResolvedValueOnce([
      pair("p1", "t1"),
      pair("p2", "t1"),
      pair("p3", "t2"),
    ]);
    const first = (await runListMentorshipPairs(ME, { limit: 2 })) as any;
    const call = mockPrisma.mentorshipPair.findMany.mock.calls[0][0];
    expect(call.orderBy).toEqual([{ termId: "asc" }, { id: "asc" }]);
    expect(call.take).toBe(3);
    expect(first.pairs.map((p: any) => p.id)).toEqual(["p1", "p2"]);
    expect(first.page.hasMore).toBe(true);

    mockPrisma.mentorshipPair.findMany.mockResolvedValueOnce([pair("p3", "t2")]);
    const second = (await runListMentorshipPairs(ME, { limit: 2, cursor: first.page.nextCursor })) as any;
    expect(JSON.stringify(mockPrisma.mentorshipPair.findMany.mock.calls[1][0].where.AND[2])).toContain("p2");
    expect(second.pairs.map((p: any) => p.id)).toEqual(["p3"]);
    expect(second.page).toMatchObject({ hasMore: false, nextCursor: null });
  });
});

// ─── manage_mentor_note ───────────────────────────────────────────────────────

describe("manage_mentor_note", () => {
  it("upsert returns existing note when one already exists", async () => {
    mockPrisma.mentorNote.findUnique.mockResolvedValue({ id: NOTE_ID });
    const out = await runManageMentorNote(ME, {
      action: "upsert",
      menteeId: MENTEE,
      projectId: "proj-1",
      termId: "term-1",
      domainId: "dom-1",
      weekOf: "2026-08-04",
    });
    expect(out).toMatchObject({ id: NOTE_ID, created: false });
  });

  it("upsert creates and seeds from default template", async () => {
    mockPrisma.mentorNote.findUnique.mockResolvedValue(null);
    mockPrisma.mentorNoteTemplate.findFirst.mockResolvedValue({ contentJson: { blocks: [] } });
    mockPrisma.mentorNote.create.mockResolvedValue({ id: "note-new", mentorId: ME });

    const out = await runManageMentorNote(ME, {
      action: "upsert",
      menteeId: MENTEE,
      projectId: "proj-1",
      termId: "term-1",
      domainId: "dom-1",
      weekOf: "2026-08-04",
    });
    expect(out).toMatchObject({ id: "note-new", created: true });
    const call = mockPrisma.mentorNote.create.mock.calls[0][0];
    expect(call.data).not.toHaveProperty("contentJson");
    expect(call.select).not.toHaveProperty("contentJson");
    expect(ensureMentorNotePage).toHaveBeenCalledWith(
      { id: "note-new", mentorId: ME },
      ME,
      { seed: { blocks: [] } },
    );
  });

  it("upsert gives a newly created note its notebook tab, as the caller", async () => {
    const created = { id: "note-new", mentorId: ME, pageId: null };
    mockPrisma.mentorNote.findUnique.mockResolvedValue(null);
    mockPrisma.mentorNoteTemplate.findFirst.mockResolvedValue(null);
    mockPrisma.mentorNote.create.mockResolvedValue(created);

    await runManageMentorNote(ME, {
      action: "upsert",
      menteeId: MENTEE,
      projectId: "proj-1",
      termId: "term-1",
      domainId: "dom-1",
      weekOf: "2026-08-04",
    });

    expect(ensureMentorNotePage).toHaveBeenCalledWith(created, ME, { seed: undefined });
  });

  it("upsert of an existing note creates no second tab", async () => {
    mockPrisma.mentorNote.findUnique.mockResolvedValue({ id: NOTE_ID });

    await runManageMentorNote(ME, {
      action: "upsert",
      menteeId: MENTEE,
      projectId: "proj-1",
      termId: "term-1",
      domainId: "dom-1",
      weekOf: "2026-08-04",
    });

    expect(ensureMentorNotePage).not.toHaveBeenCalled();
  });

  it("set_vibe updates the vibe field for the author", async () => {
    mockPrisma.mentorNote.findUnique.mockResolvedValue({ id: NOTE_ID, mentorId: ME });
    mockPrisma.mentorNote.update.mockResolvedValue({});

    const out = await runManageMentorNote(ME, { action: "set_vibe", id: NOTE_ID, vibe: "Good" });
    expect(out).toMatchObject({ ok: true });
    expect(mockPrisma.mentorNote.update).toHaveBeenCalledWith(
      expect.objectContaining({ data: { vibe: "Good" } }),
    );
  });

  it("set_vibe forbids a non-author non-Core caller", async () => {
    mockPrisma.mentorNote.findUnique.mockResolvedValue({ id: NOTE_ID, mentorId: "other-mentor" });
    await expect(
      runManageMentorNote(ME, { action: "set_vibe", id: NOTE_ID, vibe: "Ok" }),
    ).rejects.toMatchObject({ status: 403 });
  });

  it("delete removes the note for the author", async () => {
    mockPrisma.mentorNote.findUnique.mockResolvedValue({ id: NOTE_ID, mentorId: ME });
    mockPrisma.mentorNote.delete.mockResolvedValue({});

    const out = await runManageMentorNote(ME, { action: "delete", id: NOTE_ID });
    expect(out).toMatchObject({ ok: true });
    expect(mockPrisma.mentorNote.delete).toHaveBeenCalledWith({ where: { id: NOTE_ID } });
  });

  it("delete trashes the note's page", async () => {
    mockPrisma.mentorNote.findUnique.mockResolvedValue({ id: NOTE_ID, mentorId: ME, pageId: "page-1" });
    mockPrisma.mentorNote.delete.mockResolvedValue({});

    await runManageMentorNote(ME, { action: "delete", id: NOTE_ID });

    expect(archiveMentorNotePage).toHaveBeenCalledWith("page-1");
  });

  it("rejects unknown action", async () => {
    await expect(
      runManageMentorNote(ME, { action: "unknown_action" }),
    ).rejects.toMatchObject({ status: 400 });
  });

  it("rejects upsert missing required field", async () => {
    await expect(
      runManageMentorNote(ME, { action: "upsert", menteeId: MENTEE }),
    ).rejects.toMatchObject({ status: 400 });
  });
});

// ─── manage_mentorship_pair ───────────────────────────────────────────────────

describe("manage_mentorship_pair", () => {
  it("requires Core for create", async () => {
    await expect(
      runManageMentorshipPair(ME, {
        action: "create",
        menteeUserId: MENTEE,
        mentorUserId: ME,
        projectId: "p",
        termId: "t",
        domainId: "d",
      }),
    ).rejects.toMatchObject({ status: 403 });
  });

  it("requires Core for delete", async () => {
    await expect(
      runManageMentorshipPair(ME, { action: "delete", id: PAIR_ID }),
    ).rejects.toMatchObject({ status: 403 });
  });

  it("Core can create a pair and gets created=true on new", async () => {
    vi.mocked(isCore).mockResolvedValue(true);
    mockPrisma.mentorshipPair.findMany.mockResolvedValue([]);
    mockPrisma.mentorshipPair.create.mockResolvedValue({ id: PAIR_ID });

    const out = await runManageMentorshipPair(ME, {
      action: "create",
      menteeUserId: MENTEE,
      mentorUserId: ME,
      projectId: "p",
      termId: "t",
      domainId: "d",
    });
    expect(out).toMatchObject({ id: PAIR_ID, created: true });
  });

  it("Core create reassigns instead of adding a second mentor to a mentee", async () => {
    vi.mocked(isCore).mockResolvedValue(true);
    mockPrisma.mentorshipPair.findMany.mockResolvedValue([{ id: PAIR_ID }]);
    mockPrisma.mentorshipPair.update.mockResolvedValue({ id: PAIR_ID });

    const out = await runManageMentorshipPair(ME, {
      action: "create",
      menteeUserId: MENTEE,
      mentorUserId: ME,
      projectId: "p",
      termId: "t",
      domainId: "d",
    });
    expect(out).toMatchObject({ id: PAIR_ID, created: false });
    expect(mockPrisma.mentorshipPair.update).toHaveBeenCalledWith({
      where: { id: PAIR_ID },
      data: { mentorUserId: ME, manual: true },
      select: { id: true },
    });
    expect(mockPrisma.mentorshipPair.create).not.toHaveBeenCalled();
  });

  it("Core can delete an existing pair", async () => {
    vi.mocked(isCore).mockResolvedValue(true);
    mockPrisma.mentorshipPair.findUnique.mockResolvedValue({ id: PAIR_ID });
    mockPrisma.mentorshipPair.deleteMany.mockResolvedValue({ count: 1 });

    const out = await runManageMentorshipPair(ME, { action: "delete", id: PAIR_ID });
    expect(out).toMatchObject({ ok: true });
  });

  it("create emits mentorship.pair.created with the request", async () => {
    vi.mocked(isCore).mockResolvedValue(true);
    mockPrisma.mentorshipPair.findMany.mockResolvedValue([]);
    mockPrisma.mentorshipPair.create.mockResolvedValue({ id: PAIR_ID });
    const request = new Request("http://localhost/mcp");
    await runManageMentorshipPair(
      ME,
      { action: "create", menteeUserId: MENTEE, mentorUserId: ME, projectId: "p", termId: "t", domainId: "d" },
      { request },
    );
    expect(emit).toHaveBeenCalledWith(prisma, {
      type: "mentorship.pair.created",
      entityId: PAIR_ID,
      actor: { kind: "member", userId: ME },
      data: { menteeUserId: MENTEE, mentorUserId: ME, projectId: "p", termId: "t", domainId: "d" },
      request,
    });
  });

  it("delete emits mentorship.pair.deleted", async () => {
    vi.mocked(isCore).mockResolvedValue(true);
    mockPrisma.mentorshipPair.findUnique.mockResolvedValue({ id: PAIR_ID });
    mockPrisma.mentorshipPair.deleteMany.mockResolvedValue({ count: 1 });
    await runManageMentorshipPair(ME, { action: "delete", id: PAIR_ID });
    expect(emit).toHaveBeenCalledWith(
      prisma,
      expect.objectContaining({
        type: "mentorship.pair.deleted",
        actor: { kind: "member", userId: ME },
        entityId: PAIR_ID,
        data: { ids: [PAIR_ID], deleted: 1 },
      }),
    );
  });

  it("delete 404s on missing pair", async () => {
    vi.mocked(isCore).mockResolvedValue(true);
    mockPrisma.mentorshipPair.findUnique.mockResolvedValue(null);

    await expect(
      runManageMentorshipPair(ME, { action: "delete", id: "nope" }),
    ).rejects.toMatchObject({ status: 404 });
  });
});

// ─── manage_mentor_note_template ──────────────────────────────────────────────

describe("manage_mentor_note_template", () => {
  it("requires Core for all actions", async () => {
    await expect(
      runManageMentorNoteTemplate(ME, { action: "create", name: "New" }),
    ).rejects.toMatchObject({ status: 403 });
  });

  it("Core can create a template", async () => {
    vi.mocked(isCore).mockResolvedValue(true);
    mockPrisma.$transaction.mockImplementation(async (fn: (tx: unknown) => Promise<unknown>) => {
      const fakeTx = {
        mentorNoteTemplate: {
          updateMany: vi.fn().mockResolvedValue({}),
          create: vi.fn().mockResolvedValue({ id: TEMPLATE_ID }),
        },
      };
      return fn(fakeTx);
    });

    const out = await runManageMentorNoteTemplate(ME, { action: "create", name: "Week Template" });
    expect(out).toMatchObject({ id: TEMPLATE_ID });
  });

  it("create with content writes the body via collab and mirrors it into contentJson", async () => {
    vi.mocked(isCore).mockResolvedValue(true);
    mockPrisma.$transaction.mockImplementation(async (fn: (tx: unknown) => Promise<unknown>) =>
      fn({
        mentorNoteTemplate: {
          updateMany: vi.fn().mockResolvedValue({}),
          create: vi.fn().mockResolvedValue({ id: TEMPLATE_ID }),
        },
      }),
    );
    mockPrisma.mentorNoteTemplate.update.mockResolvedValue({});

    const out = await runManageMentorNoteTemplate(ME, {
      action: "create",
      name: "Week Template",
      content: "# Weekly check-in",
    });

    expect(out).toMatchObject({ id: TEMPLATE_ID });
    expect(markdownToBlocks).toHaveBeenCalledWith("# Weekly check-in", { inlineRefs: true });
    expect(replaceCollabDocContent).toHaveBeenCalledWith(
      `mentorNoteTemplate:${TEMPLATE_ID}:body`,
      [{ type: "paragraph" }],
      ME,
      "agent",
    );
    // Mirrored into the seed column so new notes pick it up.
    expect(mockPrisma.mentorNoteTemplate.update).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: TEMPLATE_ID },
        data: expect.objectContaining({ contentJson: [{ type: "paragraph" }] }),
      }),
    );
  });

  it("create with an inline image moves it to its own block and returns the warning", async () => {
    vi.mocked(isCore).mockResolvedValue(true);
    mockPrisma.$transaction.mockImplementation(async (fn: (tx: unknown) => Promise<unknown>) =>
      fn({
        mentorNoteTemplate: {
          updateMany: vi.fn().mockResolvedValue({}),
          create: vi.fn().mockResolvedValue({ id: TEMPLATE_ID }),
        },
      }),
    );
    mockPrisma.mentorNoteTemplate.update.mockResolvedValue({});

    const out = await runManageMentorNoteTemplate(ME, {
      action: "create",
      name: "Week Template",
      content: "See ![q](/api/upload/raw?key=uploads/q.png) now",
    });

    expect(markdownToBlocks).toHaveBeenCalledWith(
      "See  now\n\n![q](/api/upload/raw?key=uploads/q.png)",
      { inlineRefs: true },
    );
    expect(out).toEqual({
      id: TEMPLATE_ID,
      warnings: ['Image "q" was inside a paragraph and was moved to its own block after it'],
    });
  });

  it("Core can set isDefault on create (clears others in tx)", async () => {
    vi.mocked(isCore).mockResolvedValue(true);
    const updateMany = vi.fn().mockResolvedValue({});
    mockPrisma.$transaction.mockImplementation(async (fn: (tx: unknown) => Promise<unknown>) => {
      const fakeTx = {
        mentorNoteTemplate: {
          updateMany,
          create: vi.fn().mockResolvedValue({ id: TEMPLATE_ID }),
        },
      };
      return fn(fakeTx);
    });

    await runManageMentorNoteTemplate(ME, {
      action: "create",
      name: "Default Template",
      isDefault: true,
    });
    expect(updateMany).toHaveBeenCalledWith({ where: { isDefault: true }, data: { isDefault: false } });
  });

  it("Core can update template name", async () => {
    vi.mocked(isCore).mockResolvedValue(true);
    mockPrisma.mentorNoteTemplate.findUnique.mockResolvedValue({ id: TEMPLATE_ID });
    mockPrisma.$transaction.mockImplementation(async (fn: (tx: unknown) => Promise<unknown>) => {
      const fakeTx = {
        mentorNoteTemplate: {
          updateMany: vi.fn().mockResolvedValue({}),
          update: vi.fn().mockResolvedValue({}),
        },
      };
      return fn(fakeTx);
    });

    const out = await runManageMentorNoteTemplate(ME, {
      action: "update",
      id: TEMPLATE_ID,
      name: "Renamed",
    });
    expect(out).toMatchObject({ ok: true });
  });

  it("Core can delete a template", async () => {
    vi.mocked(isCore).mockResolvedValue(true);
    mockPrisma.mentorNoteTemplate.findUnique.mockResolvedValue({ id: TEMPLATE_ID });
    mockPrisma.mentorNoteTemplate.delete.mockResolvedValue({});

    const out = await runManageMentorNoteTemplate(ME, { action: "delete", id: TEMPLATE_ID });
    expect(out).toMatchObject({ ok: true });
  });

  it("delete 404s on missing template", async () => {
    vi.mocked(isCore).mockResolvedValue(true);
    mockPrisma.mentorNoteTemplate.findUnique.mockResolvedValue(null);

    await expect(
      runManageMentorNoteTemplate(ME, { action: "delete", id: "nope" }),
    ).rejects.toMatchObject({ status: 404 });
  });
});

describe("mentorship events from MCP writes", () => {
  const request = new Request("http://localhost/mcp");
  const actor = { kind: "member", userId: ME };

  it("manage_mentor_note delete emits mentorship.note.deleted, which also covers MCP audit", async () => {
    mockPrisma.mentorNote.findUnique.mockResolvedValue({
      id: NOTE_ID, mentorId: ME, menteeId: MENTEE, projectId: "proj-1", termId: "term-1", pageId: null,
    });
    mockPrisma.mentorNote.delete.mockResolvedValue({});
    await runManageMentorNote(ME, { action: "delete", id: NOTE_ID }, request);
    expect(emit).toHaveBeenCalledExactlyOnceWith(prisma, {
      type: "mentorship.note.deleted", entityId: NOTE_ID, actor,
      data: { mentorId: ME, menteeId: MENTEE, projectId: "proj-1", termId: "term-1" }, request,
    });
  });

  it("manage_mentor_note set_vibe emits mentorship.note.updated", async () => {
    mockPrisma.mentorNote.findUnique.mockResolvedValue({ id: NOTE_ID, mentorId: ME, vibe: null });
    mockPrisma.mentorNote.update.mockResolvedValue({});
    await runManageMentorNote(ME, { action: "set_vibe", id: NOTE_ID, vibe: "Good" }, request);
    expect(emit).toHaveBeenCalledExactlyOnceWith(prisma, {
      type: "mentorship.note.updated", entityId: NOTE_ID, actor, data: { fields: ["vibe"] }, request,
    });
  });

  it("manage_mentor_note upsert emits mentorship.note.created only for a new note", async () => {
    const args = { action: "upsert", menteeId: MENTEE, projectId: "proj-1", termId: "term-1", domainId: "dom-1", weekOf: "2026-08-05" };
    mockPrisma.mentorNote.findUnique.mockResolvedValue({ id: NOTE_ID });
    await runManageMentorNote(ME, args, request);
    expect(emit).not.toHaveBeenCalled();
    mockPrisma.mentorNote.findUnique.mockResolvedValue(null);
    mockPrisma.mentorNoteTemplate.findFirst.mockResolvedValue(null);
    mockPrisma.mentorNote.create.mockResolvedValue({ id: "n2", pageId: null });
    await runManageMentorNote(ME, args, request);
    expect(emit).toHaveBeenCalledExactlyOnceWith(prisma, expect.objectContaining({
      type: "mentorship.note.created", entityId: "n2", actor,
    }));
  });

  it("manage_mentor_note_template create, update and delete emit template events", async () => {
    vi.mocked(isCore).mockResolvedValue(true);
    mockPrisma.mentorNoteTemplate.create.mockResolvedValue({ id: TEMPLATE_ID });
    mockPrisma.mentorNoteTemplate.findUnique.mockResolvedValue({ id: TEMPLATE_ID });
    await runManageMentorNoteTemplate(ME, { action: "create", name: "T" }, request);
    await runManageMentorNoteTemplate(ME, { action: "update", id: TEMPLATE_ID, name: "U" }, request);
    await runManageMentorNoteTemplate(ME, { action: "delete", id: TEMPLATE_ID }, request);
    expect(vi.mocked(emit).mock.calls.map((c) => [c[1].type, c[1].entityId])).toEqual([
      ["mentorship.template.created", TEMPLATE_ID],
      ["mentorship.template.updated", TEMPLATE_ID],
      ["mentorship.template.deleted", TEMPLATE_ID],
    ]);
  });
});
