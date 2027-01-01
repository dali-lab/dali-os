import { beforeEach, describe, expect, it, vi } from "vitest";

const deleteMany = vi.fn();
const findUnique = vi.fn();
vi.mock("~/lib/db.server", () => ({ prisma: { collabDocument: { deleteMany, findUnique } } }));
const getCollabServer = vi.fn();
vi.mock("../server", () => ({ getCollabServer }));
const storeDocument = vi.fn();
const maybeSnapshot = vi.fn();
const loadDocument = vi.fn();
const saveEditorsWork = vi.fn();
const saveSourcedVersion = vi.fn();
const captureDoc = vi.fn((name: string, doc: unknown) => ({ state: doc, plainText: name }));
vi.mock("../persistence", () => ({ maybeSnapshot, storeDocument, loadDocument, saveEditorsWork, saveSourcedVersion, captureDoc }));
const blocksToFragment = vi.fn();
vi.mock("../blocknote-server", () => ({ BLOCKNOTE_FRAGMENT: "blocknote", blocksToFragment }));
vi.mock("../legacy/pm-to-blocknote", () => ({ ensureBlocks: (c: unknown) => c }));
const announce = vi.fn();
const agentAnnouncer = vi.fn();
const changedTextRange = vi.fn();
vi.mock("../agent-presence.server", () => ({
  agentAnnouncer,
  bodyTexts: () => [],
  changedTextRange,
}));

const { replaceCollabDocContent, clearFormDraftRoom, replaceFormDraftRoom, transactCollabDoc } = await import("../write");
const Y = await import("yjs");

function fakeServer() {
  let finishStore!: () => void;
  const events: string[] = [];
  const conn = {
    transact: vi.fn((fn: (doc: { getXmlFragment: () => unknown }) => void) => {
      fn({ getXmlFragment: () => ({}) });
      events.push("body written");
      return new Promise<void>((res) => {
        finishStore = () => {
          events.push("stored");
          res();
        };
      });
    }),
    disconnect: vi.fn(async () => {
      events.push("disconnected");
    }),
  };
  getCollabServer.mockReturnValue({ hocuspocus: { openDirectConnection: vi.fn(async () => conn) } });
  announce.mockImplementation(() => events.push("announced"));
  return { conn, events, finishStore: () => finishStore() };
}

const flush = () => new Promise((r) => setTimeout(r, 0));

beforeEach(() => {
  vi.clearAllMocks();
  agentAnnouncer.mockResolvedValue(announce);
  changedTextRange.mockReturnValue({ start: "s", end: "e" });
});

describe("replaceCollabDocContent on a live server", () => {
  it("announces the agent as soon as the body changes, before the save finishes", async () => {
    const { events, finishStore } = fakeServer();
    const done = replaceCollabDocContent("doc:p1:body", [], "u-ada");
    await flush();

    expect(events).toEqual(["body written", "announced"]);
    expect(announce).toHaveBeenCalledWith({
      action: "editing",
      docRoom: "doc:p1:body",
      range: { start: "s", end: "e" },
    });

    finishStore();
    await done;
    expect(events).toEqual(["body written", "announced", "stored", "disconnected"]);
  });

  it("starts the flag lookup before opening the document", async () => {
    fakeServer();
    const order: string[] = [];
    agentAnnouncer.mockImplementation(() => {
      order.push("flag");
      return Promise.resolve(announce);
    });
    const open = getCollabServer().hocuspocus.openDirectConnection;
    open.mockImplementation(async () => {
      order.push("open");
      return { transact: vi.fn(async (fn: (d: unknown) => void) => fn({ getXmlFragment: () => ({}) })), disconnect: vi.fn() };
    });
    await replaceCollabDocContent("doc:p1:body", [], "u-ada");
    expect(order).toEqual(["flag", "open"]);
  });

  it("still disconnects when the save fails", async () => {
    const { conn } = fakeServer();
    conn.transact.mockImplementationOnce(async () => {
      throw new Error("store failed");
    });
    await expect(replaceCollabDocContent("doc:p1:body", [], "u-ada")).rejects.toThrow("store failed");
    expect(conn.disconnect).toHaveBeenCalled();
  });
});

describe("clearFormDraftRoom", () => {
  it("empties the questions array through a direct connection when a server runs", async () => {
    const del = vi.fn();
    const conn = {
      transact: vi.fn(async (fn: (doc: unknown) => void) =>
        fn({ getArray: (key: string) => ({ length: key === "items" ? 3 : 0, delete: del }) }),
      ),
      disconnect: vi.fn(async () => {}),
    };
    const open = vi.fn(async () => conn);
    getCollabServer.mockReturnValue({ hocuspocus: { openDirectConnection: open } });

    await clearFormDraftRoom("f1");

    expect(open).toHaveBeenCalledWith("form:f1:draft");
    expect(del).toHaveBeenCalledWith(0, 3);
    expect(conn.disconnect).toHaveBeenCalled();
    expect(deleteMany).not.toHaveBeenCalled();
  });

  it("deletes the persisted room when no server runs", async () => {
    getCollabServer.mockReturnValue(null);
    await clearFormDraftRoom("f1");
    expect(deleteMany).toHaveBeenCalledWith({ where: { name: "form:f1:draft" } });
  });
});

describe("transactCollabDoc", () => {
  it("names the author on the direct connection and runs prepare before the change", async () => {
    const order: string[] = [];
    const doc = { name: "live" };
    const conn = {
      document: doc,
      transact: vi.fn(async (fn: (d: unknown) => void) => {
        fn(doc);
      }),
      disconnect: vi.fn(async () => {}),
    };
    const open = vi.fn(async () => conn);
    getCollabServer.mockReturnValue({ hocuspocus: { openDirectConnection: open } });

    const result = await transactCollabDoc(
      "doc:p1:body",
      "u-ada",
      (d) => {
        order.push("mutate");
        return d;
      },
      {
        prepare: async (d) => {
          order.push(`prepare ${(d as unknown as { name: string }).name}`);
        },
      },
    );

    expect(open).toHaveBeenCalledWith("doc:p1:body", { authorId: "u-ada" });
    expect(order).toEqual(["prepare live", "mutate"]);
    expect(result).toBe(doc);
  });

  it("does not change the doc when prepare fails", async () => {
    const conn = { document: {}, transact: vi.fn(), disconnect: vi.fn(async () => {}) };
    getCollabServer.mockReturnValue({ hocuspocus: { openDirectConnection: vi.fn(async () => conn) } });
    await expect(
      transactCollabDoc("doc:p1:body", "u", () => 1, { prepare: async () => Promise.reject(new Error("no")) }),
    ).rejects.toThrow("no");
    expect(conn.transact).not.toHaveBeenCalled();
    expect(conn.disconnect).toHaveBeenCalled();
  });

  it("saves people's edits first and the sourced result after the store", async () => {
    const order: string[] = [];
    const doc = { name: "live" };
    const conn = {
      document: doc,
      transact: vi.fn(async (fn: (d: unknown) => void) => {
        fn(doc);
        order.push("stored");
      }),
      disconnect: vi.fn(async () => {}),
    };
    const open = vi.fn(async () => conn);
    getCollabServer.mockReturnValue({ hocuspocus: { openDirectConnection: open } });
    saveEditorsWork.mockImplementation(async () => void order.push("editors"));
    saveSourcedVersion.mockImplementation(async () => void order.push("sourced"));

    await transactCollabDoc("doc:p1:body", "u-ada", () => void order.push("mutate"), { source: "agent" });

    expect(open).toHaveBeenCalledWith("doc:p1:body", { authorId: "u-ada", source: "agent" });
    expect(order).toEqual(["editors", "mutate", "stored", "sourced"]);
    expect(saveSourcedVersion).toHaveBeenCalledWith("doc:p1:body", { state: doc, plainText: "doc:p1:body" }, "u-ada", "agent");
  });

  it("saves a sourced version instead of an automatic one when no server runs", async () => {
    getCollabServer.mockReturnValue(null);
    findUnique.mockResolvedValue({ state: Y.encodeStateAsUpdate(new Y.Doc()) });
    const stored = { state: new Uint8Array([1]), plainText: "x" };
    storeDocument.mockResolvedValue(stored);
    await transactCollabDoc("doc:p1:body", "u-ada", () => {}, { source: "enhance" });
    expect(saveSourcedVersion).toHaveBeenCalledWith("doc:p1:body", stored, "u-ada", "enhance");
    expect(maybeSnapshot).not.toHaveBeenCalled();
  });

  it("seeds a doc with no saved state the way the editor would, then stores and snapshots it", async () => {
    getCollabServer.mockReturnValue(null);
    findUnique.mockResolvedValue(null);
    loadDocument.mockImplementation(async (_name: string, doc: InstanceType<typeof Y.Doc>) => {
      doc.getMap("seeded").set("from", "source");
    });
    storeDocument.mockResolvedValue({ state: new Uint8Array(), plainText: "" });

    const seen = await transactCollabDoc("blogPost:bp1:body", "u-ada", (doc) => doc.getMap("seeded").get("from"));

    expect(seen).toBe("source");
    expect(loadDocument).toHaveBeenCalledWith("blogPost:bp1:body", expect.any(Y.Doc));
    expect(maybeSnapshot).toHaveBeenCalledWith("blogPost:bp1:body", { state: new Uint8Array(), plainText: "" }, ["u-ada"]);
  });

  it("loads saved state without seeding", async () => {
    getCollabServer.mockReturnValue(null);
    const saved = new Y.Doc();
    saved.getMap("m").set("k", "saved");
    findUnique.mockResolvedValue({ state: Y.encodeStateAsUpdate(saved) });
    storeDocument.mockResolvedValue(null);

    expect(await transactCollabDoc("doc:p1:body", "u", (doc) => doc.getMap("m").get("k"))).toBe("saved");
    expect(loadDocument).not.toHaveBeenCalled();
    expect(maybeSnapshot).not.toHaveBeenCalled();
  });
});

describe("replaceFormDraftRoom", () => {
  it("swaps the room's saved questions for the given ones", async () => {
    getCollabServer.mockReturnValue(null);
    const saved = new Y.Doc();
    const old = new Y.Map<unknown>();
    old.set("key", "stale");
    saved.getArray("items").push([old]);
    findUnique.mockResolvedValue({ state: Y.encodeStateAsUpdate(saved) });
    let stored: unknown;
    storeDocument.mockImplementation(async (_name: string, doc: InstanceType<typeof Y.Doc>) => {
      stored = doc.getArray("items").toJSON();
      return null;
    });
    const questions = [
      { key: "a", type: "text", required: false, data: { label: "A" } },
      { key: "b", type: "reference", required: true, data: { label: "B", referenceExcludedProjectIds: ["p"] } },
    ];

    await replaceFormDraftRoom("f1", questions, "u1");

    expect(storeDocument).toHaveBeenCalledWith("form:f1:draft", expect.any(Y.Doc));
    expect(stored).toEqual(questions);
  });
});
