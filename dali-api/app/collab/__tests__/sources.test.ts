import { describe, it, expect, vi, beforeEach } from "vitest";
import * as Y from "yjs";

// Mock the DB + roles before importing the module under test.
vi.mock("~/lib/db.server", () => {
  const mock: any = {
    blogPost: { findUnique: vi.fn(), updateMany: vi.fn() },
    mentorNoteTemplate: { findUnique: vi.fn(), update: vi.fn() },
    resourcesPage: { findUnique: vi.fn(), updateMany: vi.fn() },
    domainLeadAssignment: { findFirst: vi.fn() },
  };
  return { prisma: mock };
});
vi.mock("~/lib/roles", () => ({ isCore: vi.fn(), currentTerm: vi.fn(), isProjectMember: vi.fn() }));

import { prisma } from "~/lib/db.server";
import { currentTerm, isCore, isProjectMember } from "~/lib/roles";
import { COLLAB_SOURCES, isStructuredRoom, seedRegistryDoc, syncRegistryDocBack } from "../sources";
import { BLOCKNOTE_FRAGMENT, blocksToFragment, plainTextToBlocks } from "../blocknote-server";
import { ydocToBlocks } from "../read";

vi.mock("../read", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../read")>();
  return { ...actual, ydocToBlocks: vi.fn(actual.ydocToBlocks) };
});
import { blocksToPlainText } from "~/components/doc/schema/configs";

const mockPrisma = prisma as any;
const mockIsCore = isCore as any;

// Legacy PM column value — seeds must survive the migration boundary.
const HELLO_PM_DOC = {
  type: "doc",
  content: [{ type: "paragraph", content: [{ type: "text", text: "Hello" }] }],
};


function docWithCommentMark(text = "hello"): Y.Doc {
  const doc = new Y.Doc();
  doc.transact(() => blocksToFragment(plainTextToBlocks(text), doc.getXmlFragment(BLOCKNOTE_FRAGMENT)));
  doc.transact(() => {
    const t = findXmlText(doc.getXmlFragment(BLOCKNOTE_FRAGMENT))[0];
    t.format(0, text.length, { "comment--abc": { id: "abc" } } as any);
  });
  return doc;
}

function docWithUnknownNode(text = "hello"): Y.Doc {
  const doc = new Y.Doc();
  const fragment = doc.getXmlFragment(BLOCKNOTE_FRAGMENT);
  doc.transact(() => blocksToFragment(plainTextToBlocks(text), fragment));
  doc.transact(() => {
    const container = (fragment.get(0) as Y.XmlElement).get(0) as Y.XmlElement;
    const ghost = new Y.XmlElement("notInServerSchema");
    const ghostText = new Y.XmlText();
    ghostText.insert(0, "ghost");
    ghost.insert(0, [ghostText]);
    container.push([ghost]);
  });
  return doc;
}

function findXmlText(el: Y.XmlFragment | Y.XmlElement, out: Y.XmlText[] = []): Y.XmlText[] {
  for (let i = 0; i < el.length; i++) {
    const c = el.get(i);
    if (c instanceof Y.XmlText) out.push(c);
    else if (c instanceof Y.XmlElement) findXmlText(c, out);
  }
  return out;
}

const stateOf = (doc: Y.Doc) => Buffer.from(Y.encodeStateAsUpdate(doc));

beforeEach(() => vi.clearAllMocks());

describe("seedRegistryDoc", () => {
  it("seeds a new room's blocknote fragment from a legacy ProseMirror column", async () => {
    mockPrisma.mentorNoteTemplate.findUnique.mockResolvedValue({ contentJson: HELLO_PM_DOC });
    const doc = new Y.Doc();
    const handled = await seedRegistryDoc("mentorNoteTemplate", "n1", doc);
    expect(handled).toBe(true);
    const { blocks, source } = ydocToBlocks(doc);
    expect(source).toBe("blocknote");
    expect(blocksToPlainText(blocks)).toBe("Hello");
  });

  it("seeds from an already-converted block JSON column", async () => {
    mockPrisma.mentorNoteTemplate.findUnique.mockResolvedValue({
      contentJson: plainTextToBlocks("Block hello"),
    });
    const doc = new Y.Doc();
    const handled = await seedRegistryDoc("mentorNoteTemplate", "n1", doc);
    expect(handled).toBe(true);
    expect(blocksToPlainText(ydocToBlocks(doc).blocks)).toBe("Block hello");
  });

  it("claims the entity but seeds nothing for the empty-object default", async () => {
    mockPrisma.mentorNoteTemplate.findUnique.mockResolvedValue({ contentJson: {} });
    const doc = new Y.Doc();
    const handled = await seedRegistryDoc("mentorNoteTemplate", "n1", doc);
    expect(handled).toBe(true);
    expect(doc.getXmlFragment(BLOCKNOTE_FRAGMENT).length).toBe(0);
  });

  it("returns false for a non-registry entity (legacy plain-text path)", async () => {
    const doc = new Y.Doc();
    expect(await seedRegistryDoc("review", "r1", doc)).toBe(false);
  });
});

describe("syncRegistryDocBack", () => {
  it("writes the live doc back to the template column as block JSON", async () => {
    const doc = new Y.Doc();
    mockPrisma.mentorNoteTemplate.findUnique.mockResolvedValue({ contentJson: HELLO_PM_DOC });
    await seedRegistryDoc("mentorNoteTemplate", "t1", doc);

    expect(await syncRegistryDocBack("mentorNoteTemplate", "t1", doc)).toBe(true);
    const arg = mockPrisma.mentorNoteTemplate.update.mock.calls[0][0];
    expect(arg.where).toEqual({ id: "t1" });
    expect(Array.isArray(arg.data.contentJson)).toBe(true);
    expect(blocksToPlainText(arg.data.contentJson)).toBe("Hello");
  });

  it("returns false for a non-registry entity", async () => {
    const doc = new Y.Doc();
    expect(await syncRegistryDocBack("review", "r1", doc)).toBe(false);
  });
});

describe("authorize", () => {
  it("no longer registers a mentorNote room", async () => {
    expect(COLLAB_SOURCES.mentorNote).toBeUndefined();
    expect(await seedRegistryDoc("mentorNote", "n1", new Y.Doc())).toBe(false);
    expect(await syncRegistryDocBack("mentorNote", "n1", new Y.Doc())).toBe(false);
  });

  it("mentorNoteTemplate: Core only", async () => {
    mockIsCore.mockResolvedValue(true);
    expect(await COLLAB_SOURCES.mentorNoteTemplate.authorize("u1", "t1")).toBe(true);
    mockIsCore.mockResolvedValue(false);
    expect(await COLLAB_SOURCES.mentorNoteTemplate.authorize("u1", "t1")).toBe(false);
  });
});

describe("isStructuredRoom", () => {
  it("treats slide decks like whiteboards, which are Y.Map rooms", () => {
    expect(isStructuredRoom("slides")).toBe(true);
    expect(isStructuredRoom("whiteboard")).toBe(true);
    expect(isStructuredRoom("doc")).toBe(false);
  });
});

describe("syncRegistryDocBack leaves the live doc alone", () => {
  const fixtures: Array<[string, () => Y.Doc]> = [
    ["a comment mark", () => docWithCommentMark("hello")],
    ["a node the server schema does not know", () => docWithUnknownNode("hello")],
  ];

  it.each(fixtures)("emits no update and keeps the state bytes with %s", async (_name, make) => {
    const doc = make();
    const before = stateOf(doc);
    const updates: Uint8Array[] = [];
    doc.on("update", (u: Uint8Array) => updates.push(u));

    await syncRegistryDocBack("blogPost", "n1", doc);

    expect(updates).toEqual([]);
    expect(stateOf(doc).equals(before)).toBe(true);
  });

  it("writes the commented text into the source column", async () => {
    await syncRegistryDocBack("blogPost", "n1", docWithCommentMark("hello"));
    const data = mockPrisma.blogPost.updateMany.mock.calls[0][0].data;
    expect(blocksToPlainText(data.contentJson)).toBe("hello");
  });

  it.each(["form", "rubric", "signing"])("does not decode the %s room and still reports it handled", async (entity) => {
    vi.mocked(ydocToBlocks).mockClear();
    await expect(syncRegistryDocBack(entity, "x1", docWithCommentMark())).resolves.toBe(true);
    expect(ydocToBlocks).not.toHaveBeenCalled();
  });

  it("reports an unregistered entity as not handled", async () => {
    await expect(syncRegistryDocBack("nope", "x1", new Y.Doc())).resolves.toBe(false);
  });
});


describe("resources source", () => {
  const source = COLLAB_SOURCES.resources!;

  beforeEach(() => {
    vi.resetAllMocks();
    mockIsCore.mockResolvedValue(false);
    (currentTerm as any).mockResolvedValue({ id: "t1" });
    mockPrisma.domainLeadAssignment.findFirst.mockResolvedValue(null);
  });

  it("lets Core and the page's creator edit", async () => {
    mockPrisma.resourcesPage.findUnique.mockResolvedValue({ domainId: "d1", createdById: "u9" });
    expect(await source.authorize("u9", "p1")).toBe(true);
    mockIsCore.mockResolvedValue(true);
    expect(await source.authorize("u2", "p1")).toBe(true);
  });

  it("lets a lead of the page's domain edit this term", async () => {
    mockPrisma.resourcesPage.findUnique.mockResolvedValue({ domainId: "d1", createdById: "u9" });
    mockPrisma.domainLeadAssignment.findFirst.mockResolvedValue({ id: "l1" });
    expect(await source.authorize("u2", "p1")).toBe(true);
    expect(mockPrisma.domainLeadAssignment.findFirst.mock.calls[0][0].where).toEqual({ userId: "u2", domainId: "d1", termId: "t1" });
  });

  it("refuses anyone else and a page that doesn't exist", async () => {
    mockPrisma.resourcesPage.findUnique.mockResolvedValue({ domainId: "d1", createdById: "u9" });
    expect(await source.authorize("u2", "p1")).toBe(false);
    mockPrisma.resourcesPage.findUnique.mockResolvedValue(null);
    expect(await source.authorize("u2", "missing")).toBe(false);
  });

  it("seeds from contentJson and writes synced blocks back to it", async () => {
    mockPrisma.resourcesPage.findUnique.mockResolvedValue({ contentJson: [{ id: "b" }] });
    expect(await source.seed("p1")).toEqual([{ id: "b" }]);
    mockPrisma.resourcesPage.findUnique.mockResolvedValue(null);
    expect(await source.seed("p1")).toBeNull();
    await source.syncBack!("p1", [{ id: "c" }] as any);
    expect(mockPrisma.resourcesPage.updateMany).toHaveBeenCalledWith({ where: { id: "p1" }, data: { contentJson: [{ id: "c" }] } });
  });
});

describe("a project's About", () => {
  it.each([
    [true, false, true],
    [false, true, true],
    [false, false, false],
  ])("with core %s and on the project %s, may edit: %s", async (core, member, allowed) => {
    vi.mocked(isCore).mockResolvedValue(core);
    vi.mocked(isProjectMember).mockResolvedValue(member);
    expect(await COLLAB_SOURCES.projectAbout!.authorize("u1", "p1")).toBe(allowed);
  });
});
