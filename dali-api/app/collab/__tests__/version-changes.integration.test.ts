import { beforeEach, describe, expect, it } from "vitest";
import * as Y from "yjs";
import { prisma } from "~/lib/db.server";
import { versionChanges } from "~/collab/version-changes.server";
import { blocksToFragment, type DocBlock } from "~/collab/blocknote-server";
import { captureDoc } from "~/collab/persistence";
import { seedDeck } from "./seed-deck";

const NAME = "doc:page1:body";
const para = (id: string, text: string, type = "paragraph"): DocBlock => ({
  id, type, props: {}, content: [{ type: "text", text, styles: {} }], children: [],
});
const prose = (blocks: DocBlock[]) => {
  const doc = new Y.Doc();
  blocksToFragment(blocks, doc.getXmlFragment("blocknote"));
  return doc;
};
const save = (id: string, minute: number, doc: Y.Doc, name = NAME) =>
  prisma.collabDocumentVersion.create({
    data: { id, name, ...captureDoc(name, doc), authorIds: [], createdAt: new Date(Date.UTC(2026, 11, 1, 12, minute)) },
  });
const setCurrent = async (doc: Y.Doc, name = NAME) => {
  await prisma.collabDocument.update({ where: { name }, data: { state: captureDoc(name, doc).state } });
};

beforeEach(async () => {
  for (const name of [NAME, "slides:p1:deck"]) await prisma.collabDocument.create({ data: { name, state: new Uint8Array([0, 0]) } });
});

describe("versionChanges", () => {
  it("compares with the version just before it, rendered with the changed words marked", async () => {
    await save("v0", 0, prose([para("a", "older still")]));
    await save("v1", 1, prose([para("a", "due on Friday at noon"), para("b", "Gone")]));
    const version = await save("v2", 2, prose([para("a", "due on Monday at noon"), para("h", "New", "heading")]));
    expect((await versionChanges(version, "previous")).rows).toEqual([
      { kind: "changed", depth: 0, formatting: false, html: "<p>due on <del>Friday</del><ins>Monday</ins> at noon</p>" },
      { kind: "added", depth: 0, formatting: false, html: expect.stringMatching(/^<h1[^>]*>New<\/h1>$/) },
      { kind: "removed", depth: 0, formatting: false, html: "<p>Gone</p>" },
    ]);
  });

  it("has nothing to compare the oldest version with", async () => {
    const version = await save("v1", 1, prose([para("a", "First")]));
    expect(await versionChanges(version, "previous")).toEqual({ rows: null });
  });

  it("shows what was added since when compared with the current document", async () => {
    const version = await save("v1", 1, prose([para("a", "First")]));
    await setCurrent(prose([para("a", "First"), para("b", "Since then")]));
    const { rows } = await versionChanges(version, "current");
    expect(rows!.map((r) => [r.kind, r.html])).toEqual([["same", "<p>First</p>"], ["added", "<p>Since then</p>"]]);
  });

  it("doesn't count a new comment as a change", async () => {
    const doc = prose([para("a", "Discuss this")]);
    await save("v1", 1, doc);
    const find = (node: Y.XmlFragment | Y.XmlElement): Y.XmlText =>
      node.get(0) instanceof Y.XmlText ? (node.get(0) as Y.XmlText) : find(node.get(0) as Y.XmlElement);
    find(doc.getXmlFragment("blocknote")).format(0, 7, { "comment--t1": { threadId: "t1", orphan: false } });
    const version = await save("v2", 2, doc);
    expect((await versionChanges(version, "previous")).rows).toEqual([
      { kind: "same", depth: 0, formatting: false, html: "<p>Discuss this</p>" },
    ]);
  });

  it("escapes text that looks like HTML", async () => {
    await save("v1", 1, prose([para("a", "safe")]));
    const version = await save("v2", 2, prose([para("a", "<img src=x onerror=alert(1)>")]));
    const html = (await versionChanges(version, "previous")).rows!.map((r) => r.html).join("");
    expect(html).toContain("&lt;img");
    expect(html).not.toContain("<img");
  });

  it("compares a slide deck by its text", async () => {
    const deck = (title: string) => {
      const doc = new Y.Doc();
      seedDeck(doc, [{ id: "a", layout: "title", title }]);
      return doc;
    };
    await save("s1", 1, deck("Quarterly review for spring"), "slides:p1:deck");
    const version = await save("s2", 2, deck("Quarterly review for fall"), "slides:p1:deck");
    const { rows } = await versionChanges(version, "previous");
    expect(rows!.map((r) => r.html).join("")).toContain("Quarterly review for <del>spring</del><ins>fall</ins>");
  });
});
