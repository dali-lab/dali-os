import * as Y from "yjs";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { BLOCKNOTE_FRAGMENT, blocksToFragment, plainTextToBlocks } from "~/collab/blocknote-server";
import { pageDocName, slidesRoomName } from "~/collab/roomName";
import { addSlide } from "~/components/slides/deck/deck-ops";
import { initDeck, slidesMap, textOf } from "~/components/slides/deck/model";
import { prisma } from "~/lib/db.server";
import { makePage, makeUser } from "~/lib/__tests__/integration-fixtures.docs";
import { loadCardPreview } from "../card-preview.server";

const request = new Request("http://x.test/drive");
let me: string;
let other: string;

async function store(name: string, build: (doc: Y.Doc) => void) {
  const doc = new Y.Doc();
  build(doc);
  await prisma.collabDocument.create({ data: { name, state: Y.encodeStateAsUpdate(doc) as Uint8Array<ArrayBuffer> } });
}
const write = (pageId: string, text: string) => store(pageDocName(pageId), (doc) => blocksToFragment(plainTextToBlocks(text), doc.getXmlFragment(BLOCKNOTE_FRAGMENT)));
const load = (page: { id: string; kind: string; title: string; contentDocId: string | null }, canEdit = true, userId = me) => loadCardPreview(userId, { ...page, canEdit }, request);

beforeEach(async () => {
  me = (await makeUser("Ada", "L")).id;
  other = (await makeUser("Theo", "A")).id;
  await prisma.dALIMember.createMany({ data: [{ userId: me }, { userId: other }] });
});

describe("loadCardPreview", () => {
  it("reads the start of a document, and nothing for a blank one", async () => {
    const page = await makePage(me, { title: "Plan" });
    expect(await load(page)).toBeNull();
    await write(page.id, "Goals\nShip the map");
    expect(await load(page)).toEqual({ type: "text", lines: [{ kind: "text", text: "Goals" }, { kind: "text", text: "Ship the map" }] });
  });

  it("leaves out a document's opening heading when it is the card's title", async () => {
    const page = await makePage(me, { title: "Plan" });
    const heading = { type: "heading", props: { level: 1 }, content: "Plan" };
    await store(pageDocName(page.id), (doc) => blocksToFragment([heading, ...plainTextToBlocks("Goals")] as never, doc.getXmlFragment(BLOCKNOTE_FRAGMENT)));
    expect(await load(page)).toEqual({ type: "text", lines: [{ kind: "text", text: "Goals" }] });
  });

  it("reads a document stored under its own room name", async () => {
    const { id } = await makePage(me, { title: "Handbook" });
    const page = await prisma.page.update({ where: { id }, data: { contentDocId: "seeded:handbook" } });
    await store("seeded:handbook", (doc) => blocksToFragment(plainTextToBlocks("Welcome"), doc.getXmlFragment(BLOCKNOTE_FRAGMENT)));
    expect(await load(page)).toEqual({ type: "text", lines: [{ kind: "text", text: "Welcome" }] });
  });

  it("shows a notebook's latest note that has happened, passing over ones the viewer can't open", async () => {
    const notebook = await makePage(me, { title: "Notes", kind: "Notebook" });
    const note = async (owner: string, title: string, daysAgo: number, linkAccess: "Restricted" | "LabMembers") => {
      const row = await makePage(owner, { title, parentPageId: notebook.id });
      await prisma.page.update({ where: { id: row.id }, data: { linkAccess, meetingOccurrenceStart: new Date(Date.now() - daysAgo * 86_400_000) } });
      await write(row.id, `Body of ${title}`);
    };
    await note(other, "Next week", -7, "LabMembers");
    await note(other, "Secret", 1, "Restricted");
    await note(other, "Tuesday", 2, "LabMembers");
    await note(other, "Monday", 3, "LabMembers");
    expect(await load(notebook)).toEqual({ type: "text", tabs: ["Tuesday", "Monday"], lines: [{ kind: "text", text: "Body of Tuesday" }] });
  });

  it("shows a form's latest questions to people who can edit it, and to nobody else", async () => {
    const page = await makePage(me, { title: "Sign-up", kind: "Form" });
    const version = (versionNumber: number, label: string) => ({ versionNumber, createdById: me, questions: [{ key: label, type: "text", required: false, data: { label } }] });
    await prisma.form.create({ data: { id: page.id, name: "Sign-up", createdById: me, versions: { create: [version(1, "Old"), version(2, "New")] } } });
    expect(await load(page)).toEqual({ type: "form", questions: [{ label: "New" }] });
    expect(await load(page, false)).toBeNull();
  });

  it("shows the first slide that isn't skipped or blank, without writing to the deck", async () => {
    const page = await makePage(me, { title: "Deck", kind: "Slides" });
    expect(await load(page)).toBeNull();
    expect(await prisma.collabDocument.count({ where: { name: slidesRoomName(page.id) } })).toBe(0);
    let second = "";
    await store(slidesRoomName(page.id), (doc) => {
      initDeck(doc);
      const first = addSlide(doc, "title", null);
      second = addSlide(doc, "title", first);
      slidesMap(doc).get(first)!.set("skipped", true);
      blocksToFragment(plainTextToBlocks("Trail Maps"), textOf(slidesMap(doc).get(second)!).get("title")!);
    });
    expect(await load(page)).toMatchObject({ type: "slide", themeId: "dali-dark", slide: { id: second } });
  });

  it("keeps the drawing when the content can't be read", async () => {
    const logged = vi.spyOn(console, "error").mockImplementation(() => {});
    const page = await makePage(me, { title: "Deck", kind: "Slides" });
    await prisma.collabDocument.create({ data: { name: slidesRoomName(page.id), state: new Uint8Array([9, 9, 9]) } });
    expect(await load(page)).toBeNull();
    expect(logged).toHaveBeenCalled();
    logged.mockRestore();
  });
});
