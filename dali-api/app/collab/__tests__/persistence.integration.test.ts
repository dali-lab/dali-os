import { beforeEach, describe, expect, it } from "vitest";
import { prisma } from "~/lib/db.server";
import * as Y from "yjs";
import { maybeSnapshot, restoreVersion, saveEditorsWork, saveSourcedVersion, saveVersion } from "~/collab/persistence";
import { drainAuthors, recordAuthor } from "~/collab/pending-authors.server";
import { blocksToFragment } from "~/collab/blocknote-server";

const NAME = "doc:page1:body";
const stored = (text = "hello", last = 3) => ({ state: new Uint8Array([1, 2, last]) as Uint8Array<ArrayBuffer>, plainText: text });

beforeEach(async () => {
  drainAuthors(NAME);
  await prisma.collabDocument.create({ data: { name: NAME, state: new Uint8Array([0]) } });
});

const versions = (name = NAME) => prisma.collabDocumentVersion.findMany({ where: { name }, orderBy: { createdAt: "asc" } });

describe("maybeSnapshot", () => {
  it("writes the first snapshot with state, text and authors", async () => {
    expect(await maybeSnapshot(NAME, stored("first"), ["u1", "u2"])).toBe(true);
    const [v] = await versions();
    expect(v.plainText).toBe("first");
    expect(v.authorIds).toEqual(["u1", "u2"]);
    expect(Array.from(v.state)).toEqual([1, 2, 3]);
  });

  const setLatestAge = (ms: number) =>
    prisma.collabDocumentVersion.updateMany({ where: { name: NAME }, data: { createdAt: new Date(Date.now() - ms) } });

  it("throttles inside the 30s window and snapshots again after it", async () => {
    expect(await maybeSnapshot(NAME, stored(), [])).toBe(true);
    await setLatestAge(29_000);
    expect(await maybeSnapshot(NAME, stored(), [])).toBe(false);
    expect(await versions()).toHaveLength(1);
    await setLatestAge(31_000);
    expect(await maybeSnapshot(NAME, stored("later", 4), [])).toBe(true);
    expect(await versions()).toHaveLength(2);
  });

  it("saves nothing when a document was opened and closed without a change", async () => {
    await saveSourcedVersion(NAME, stored(), "ada", "ask-ai");
    await setLatestAge(31_000);
    expect(await maybeSnapshot(NAME, stored(), [])).toBe(false);
    expect(await versions()).toHaveLength(1);
  });

  it("concurrent stores on one doc produce exactly one snapshot", async () => {
    const results = await Promise.all(Array.from({ length: 8 }, () => maybeSnapshot(NAME, stored(), ["u1"])));
    expect(results.filter(Boolean)).toHaveLength(1);
    expect(await versions()).toHaveLength(1);
  });

  it("throttles per document, not globally", async () => {
    await prisma.collabDocument.create({ data: { name: "doc:page2:body", state: new Uint8Array([0]) } });
    const [a, b] = await Promise.all([maybeSnapshot(NAME, stored(), []), maybeSnapshot("doc:page2:body", stored(), [])]);
    expect([a, b]).toEqual([true, true]);
  });

  it("never snapshots a presence room", async () => {
    expect(await maybeSnapshot("presence:global", stored(), [])).toBe(false);
    expect(await prisma.collabDocumentVersion.count()).toBe(0);
  });
});

const docWith = (text: string) => {
  const doc = new Y.Doc();
  setText(doc, text);
  return doc;
};
const setText = (doc: Y.Doc, text: string) =>
  blocksToFragment(
    [{ id: "a", type: "paragraph", props: {}, content: [{ type: "text", text, styles: {} }], children: [] }],
    doc.getXmlFragment("blocknote"),
  );
const summary = async () => (await versions()).map((v) => [v.plainText, v.authorIds, v.sources, v.label]);

describe("saveVersion authors", () => {
  it("credits the people who typed, not whoever triggered the save", async () => {
    recordAuthor(NAME, "grace");
    await saveVersion(NAME, docWith("typed"), "Before enhance");
    expect(await summary()).toEqual([["typed", ["grace"], [], "Before enhance"]]);
  });

  it("falls back to the last version's authors when nobody has typed since", async () => {
    await maybeSnapshot(NAME, stored("typed"), ["grace"]);
    await saveVersion(NAME, docWith("typed"), "Before enhance");
    expect((await versions())[1]!.authorIds).toEqual(["grace"]);
  });

  it("keeps the authors for the next version when the save fails", async () => {
    recordAuthor("doc:missing:body", "grace");
    await expect(saveVersion("doc:missing:body", docWith("x"), null)).rejects.toThrow();
    expect(drainAuthors("doc:missing:body")).toEqual(["grace"]);
  });

  it("gives typed edits their own version only when there are some", async () => {
    await saveEditorsWork(NAME, docWith("same"));
    expect(await versions()).toEqual([]);
    recordAuthor(NAME, "grace");
    await saveEditorsWork(NAME, docWith("typed"));
    expect(await summary()).toEqual([["typed", ["grace"], [], null]]);
  });
});

describe("saveSourcedVersion", () => {
  it("saves right after another version, inside the 30s limit", async () => {
    await maybeSnapshot(NAME, stored("typed"), ["ada"]);
    await saveSourcedVersion(NAME, stored("ai"), "ada", "ask-ai");
    expect(await summary()).toEqual([["typed", ["ada"], [], null], ["ai", ["ada"], ["ask-ai"], null]]);
  });

  it("folds a quick run of edits by one agent into one version with the latest text", async () => {
    await saveSourcedVersion(NAME, stored("one"), "ada", "agent");
    await saveSourcedVersion(NAME, stored("two"), "ada", "agent");
    expect(await summary()).toEqual([["two", ["ada"], ["agent"], null]]);
  });

  it.each([
    ["another person", async () => saveSourcedVersion(NAME, stored("two"), "grace", "agent")],
    ["another source", async () => saveSourcedVersion(NAME, stored("two"), "ada", "ask-ai")],
    [
      "a version someone named",
      async () => {
        await prisma.collabDocumentVersion.updateMany({ data: { label: "Keep" } });
        await saveSourcedVersion(NAME, stored("two"), "ada", "agent");
      },
    ],
    [
      "an older run",
      async () => {
        await prisma.collabDocumentVersion.updateMany({ data: { createdAt: new Date(Date.now() - 31_000) } });
        await saveSourcedVersion(NAME, stored("two"), "ada", "agent");
      },
    ],
  ])("starts a new version after %s", async (_name, next) => {
    await saveSourcedVersion(NAME, stored("one"), "ada", "agent");
    await next();
    expect((await versions()).map((v) => v.plainText)).toEqual(["one", "two"]);
  });
});

describe("restoreVersion", () => {
  it("saves what it replaces, then the restored content under the person who restored it", async () => {
    const old = docWith("old");
    const { id } = await prisma.collabDocumentVersion.create({
      data: { name: NAME, state: Y.encodeStateAsUpdate(old) as Uint8Array<ArrayBuffer>, plainText: "old", authorIds: ["ada"] },
    });
    const live = docWith("unsaved work");
    recordAuthor(NAME, "grace");
    const server = {
      hocuspocus: {
        openDirectConnection: async () => ({ document: live, transact: async (fn: (d: Y.Doc) => void) => fn(live), disconnect: async () => {} }),
      },
    };
    await restoreVersion(server as never, NAME, id, "ben");
    expect(await summary()).toEqual([
      ["old", ["ada"], [], null],
      ["unsaved work", ["grace"], [], "Before restore"],
      ["old", ["ben"], ["restore"], null],
    ]);
  });
});
