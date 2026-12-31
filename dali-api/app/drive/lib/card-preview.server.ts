import Papa from "papaparse";
import * as Y from "yjs";
import { readDocAsBlocks } from "~/collab/read";
import { pageDocName, slidesRoomName } from "~/collab/roomName";
import { noteTabLabel, openingTab } from "~/components/notebooks/note-trail";
import { comparePos, isDeleted, slidesMap } from "~/components/slides/deck/model";
import { deckFields, snapshotSlide, type RenderElement } from "~/components/slides/deck/snapshot";
import { clip, previewLines, type CardPreview } from "~/drive/lib/card-preview";
import { prisma } from "~/lib/db.server";
import { getExtension, resolveContentType } from "~/lib/file-type";
import { getPageAccessBulk, PAGE_ACCESS_SELECT } from "~/lib/pageAccess.server";
import { getObjectStart, isS3Configured } from "~/lib/s3.server";

// Forms import Drive, so Drive reaches them lazily to keep the domains one-way.
const formQuestions = () => import("~/forms/lib/form-preview");

const TABS_SHOWN = 3;

type DocPage = { id: string; contentDocId: string | null };

async function documentPreview(page: DocPage, cardTitle: string): Promise<CardPreview | null> {
  const lines = previewLines(await readDocAsBlocks(page.contentDocId ?? pageDocName(page.id)), cardTitle);
  return lines.length > 0 ? { type: "text", lines } : null;
}

async function notebookPreview(userId: string, { id: notebookId, title }: { id: string; title: string }, request: Request): Promise<CardPreview | null> {
  const tabs = await prisma.page.findMany({
    where: { parentPageId: notebookId, archivedAt: null },
    orderBy: { meetingOccurrenceStart: "desc" },
    select: { ...PAGE_ACCESS_SELECT, title: true, contentDocId: true, meetingOccurrenceStart: true },
  });
  const access = await getPageAccessBulk(userId, tabs, request);
  const visible = tabs.filter((tab) => access.get(tab.id)?.canView);
  const latest = openingTab(visible);
  const preview = latest && (await documentPreview(latest, title));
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
  page: DocPage & { title: string; kind: string; canEdit: boolean },
  request: Request,
): Promise<CardPreview | null> {
  try {
    switch (page.kind) {
      case "FreeForm":
        return await documentPreview(page, page.title);
      case "Notebook":
        return await notebookPreview(userId, page, request);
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

const CSV_START_BYTES = 16 * 1024;
const TABLE_ROWS = 9;
const TABLE_COLUMNS = 4;

type FileVersion = { s3Key: string; fileName: string; contentType: string | null };

const isDelimitedText = ({ fileName, contentType }: FileVersion) =>
  [".csv", ".tsv"].includes(getExtension(fileName)) || /^text\/(csv|tab-separated-values)/i.test(resolveContentType(fileName, contentType));

/** The top left of a CSV. `cut` says the bytes stop partway through the file, so the last row may be incomplete. */
export function csvTable(bytes: Uint8Array, cut: boolean): CardPreview | null {
  const text = new TextDecoder().decode(bytes);
  if (text.includes("\0")) return null;
  const parsed = Papa.parse<string[]>(text, { skipEmptyLines: "greedy" }).data;
  const rows = (cut ? parsed.slice(0, -1) : parsed).slice(0, TABLE_ROWS);
  const columns = Math.min(TABLE_COLUMNS, Math.max(0, ...rows.map((row) => row.length)));
  return rows.length > 0 ? { type: "table", rows: rows.map((row) => Array.from({ length: columns }, (_, i) => clip(row[i] ?? ""))) } : null;
}

/** What a Drive card shows of an uploaded file, or null to keep its drawing. Pass only files the viewer can open. */
export async function loadFilePreview(file: { id: string; currentVersion: FileVersion | null }): Promise<CardPreview | null> {
  if (!file.currentVersion || !isDelimitedText(file.currentVersion) || !isS3Configured()) return null;
  try {
    const bytes = await getObjectStart(file.currentVersion.s3Key, CSV_START_BYTES);
    return csvTable(bytes, bytes.length === CSV_START_BYTES);
  } catch (err) {
    console.error(`[drive] card preview failed for file ${file.id}`, err instanceof Error ? err.name : "unknown error");
    return null;
  }
}
