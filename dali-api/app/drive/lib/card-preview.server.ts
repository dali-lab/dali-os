import * as Y from "yjs";
import { readDocAsBlocks } from "~/collab/read";
import { pageDocName, slidesRoomName } from "~/collab/roomName";
import { noteTabLabel, openingTab } from "~/components/notebooks/note-trail";
import { comparePos, isDeleted, slidesMap } from "~/components/slides/deck/model";
import { deckFields, snapshotSlide, type RenderElement } from "~/components/slides/deck/snapshot";
import { previewLines, type CardPreview } from "~/drive/lib/card-preview";
import { prisma } from "~/lib/db.server";
import { getPageAccessBulk, PAGE_ACCESS_SELECT } from "~/lib/pageAccess.server";

// Forms import Drive, so Drive reaches them lazily to keep the domains one-way.
const formQuestions = () => import("~/forms/lib/form-preview");

const TABS_SHOWN = 3;

type DocPage = { id: string; contentDocId: string | null };

async function documentPreview(page: DocPage): Promise<CardPreview | null> {
  const lines = previewLines(await readDocAsBlocks(page.contentDocId ?? pageDocName(page.id)));
  return lines.length > 0 ? { type: "text", lines } : null;
}

async function notebookPreview(userId: string, notebookId: string, request: Request): Promise<CardPreview | null> {
  const tabs = await prisma.page.findMany({
    where: { parentPageId: notebookId, archivedAt: null },
    orderBy: { meetingOccurrenceStart: "desc" },
    select: { ...PAGE_ACCESS_SELECT, title: true, contentDocId: true, meetingOccurrenceStart: true },
  });
  const access = await getPageAccessBulk(userId, tabs, request);
  const visible = tabs.filter((tab) => access.get(tab.id)?.canView);
  const latest = openingTab(visible);
  const preview = latest && (await documentPreview(latest));
  if (!latest || preview?.type !== "text") return null;
  const start = visible.indexOf(latest);
  return { ...preview, tabs: visible.slice(start, start + TABS_SHOWN).map((tab) => noteTabLabel(tab) || "Untitled") };
}

async function formPreview(formId: string): Promise<CardPreview | null> {
  const version = await prisma.formVersion.findFirst({ where: { formId }, orderBy: { versionNumber: "desc" }, select: { questions: true } });
  const { previewQuestions } = await formQuestions();
  const questions = previewQuestions(version?.questions);
  return questions.length > 0 ? { type: "form", questions } : null;
}

const drawsSomething = (element: RenderElement) =>
  element.kind === "text" ? element.blocks.length > 0 : element.kind === "image" ? Boolean(element.src) : element.kind !== "group";

/** The first slide people see, decoding only that slide. Null when it is blank. */
export function firstSlide(state: Uint8Array): CardPreview | null {
  const doc = new Y.Doc();
  try {
    Y.applyUpdate(doc, state);
    const [first] = [...slidesMap(doc)]
      .filter(([, slide]) => !isDeleted(slide) && slide.get("skipped") !== true)
      .map(([id, slide]) => ({ id, slide, pos: Number(slide.get("pos") ?? 0) }))
      .sort(comparePos);
    if (!first) return null;
    const slide = snapshotSlide(first.id, first.slide);
    if (slide.background?.kind !== "image" && !slide.elements.some(drawsSomething)) return null;
    return { type: "slide", themeId: deckFields(doc).themeId, slide };
  } finally {
    doc.destroy();
  }
}

async function slidesPreview(pageId: string): Promise<CardPreview | null> {
  const row = await prisma.collabDocument.findUnique({ where: { name: slidesRoomName(pageId) }, select: { state: true } });
  return row ? firstSlide(new Uint8Array(row.state)) : null;
}

/**
 * What a Drive card shows of a page's content, or null to keep its drawing. Pass only pages the viewer can open.
 * A form's questions are for people who can edit it, because a viewer may not be meant to see them before it opens.
 */
export async function loadCardPreview(
  userId: string,
  page: DocPage & { kind: string; canEdit: boolean },
  request: Request,
): Promise<CardPreview | null> {
  try {
    switch (page.kind) {
      case "FreeForm":
        return await documentPreview(page);
      case "Notebook":
        return await notebookPreview(userId, page.id, request);
      case "Slides":
        return await slidesPreview(page.id);
      case "Form":
        return page.canEdit ? await formPreview(page.id) : null;
      default:
        return null;
    }
  } catch (err) {
    console.error(`[drive] card preview failed for page ${page.id}`, err instanceof Error ? err.name : "unknown error");
    return null;
  }
}
