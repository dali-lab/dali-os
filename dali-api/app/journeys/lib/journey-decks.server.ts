import { prisma } from "~/lib/db.server";
import { getPageAccessBulk, PAGE_ACCESS_SELECT } from "~/lib/pageAccess.server";
import { deckAccess, readDeckModel } from "~/lib/slide-decks.server";
import { toRenderDeck } from "~/collab/read-deck.server";
import { moduleTitle } from "./journey";
import type { JourneyContent, JourneyDeckCopy, JourneyModule } from "./types";

export type DeckCopyResult = { ok: true; title: string; copy: JourneyDeckCopy } | { ok: false; reason: "missing" | "empty" };

export async function copyDeck(userId: string, pageId: string, request?: Request): Promise<DeckCopyResult> {
  const access = await deckAccess(userId, pageId, request);
  if (!access.ok) return { ok: false, reason: "missing" };
  const { themeId, slides } = toRenderDeck(await readDeckModel(pageId));
  const shown = slides.filter((s) => !s.skipped);
  if (shown.length === 0) return { ok: false, reason: "empty" };
  return { ok: true, title: access.page.title, copy: { themeId, slides: shown } };
}

function deckIssue(mod: JourneyModule, reason: "missing" | "empty"): string {
  const name = moduleTitle(mod);
  return reason === "missing"
    ? `${name}: the Drive deck was deleted or you can't open it.`
    : `${name}: the Drive deck has no slides.`;
}

/** Every linked deck copied into the content, as publishing needs, or what stops a deck from being copied. */
export async function copyJourneyDecks(
  userId: string,
  content: JourneyContent,
  request?: Request,
): Promise<{ content: JourneyContent; issues: string[] }> {
  const issues: string[] = [];
  const modules = await Promise.all(
    content.modules.map(async (m) => {
      if (!m.deck) return m;
      const result = await copyDeck(userId, m.deck.pageId, request);
      if (!result.ok) {
        issues.push(deckIssue(m, result.reason));
        return m;
      }
      return { ...m, deck: { pageId: m.deck.pageId, title: result.title || m.deck.title, copy: result.copy } };
    }),
  );
  return { content: { ...content, modules }, issues };
}

/** Each linked deck as it is now, for previews. A deck the viewer can't open, or with no slides, comes back with no copy. */
export async function withLiveDecks(userId: string, content: JourneyContent, request?: Request): Promise<JourneyContent> {
  const modules = await Promise.all(
    content.modules.map(async (m) => {
      if (!m.deck) return m;
      const result = await copyDeck(userId, m.deck.pageId, request);
      const deck = { pageId: m.deck.pageId, title: result.ok ? result.title || m.deck.title : m.deck.title };
      return { ...m, deck: result.ok ? { ...deck, copy: result.copy } : deck };
    }),
  );
  return { ...content, modules };
}

export interface DeckOption {
  id: string;
  title: string;
  updatedAt: string;
}

const DECK_SCAN = 100;
export const DECK_RESULTS = 20;

/** Slide decks the viewer can open, newest first, whose title contains the query. */
export async function searchDecks(userId: string, query: string, request?: Request): Promise<DeckOption[]> {
  const q = query.trim().slice(0, 100);
  const rows = await prisma.page.findMany({
    where: {
      kind: "Slides",
      archivedAt: null,
      isTemplate: false,
      ...(q ? { title: { contains: q, mode: "insensitive" as const } } : {}),
    },
    select: { ...PAGE_ACCESS_SELECT, title: true, updatedAt: true },
    orderBy: { updatedAt: "desc" },
    take: DECK_SCAN,
  });
  const access = await getPageAccessBulk(userId, rows, request);
  return rows
    .filter((r) => access.get(r.id)?.canView === true)
    .slice(0, DECK_RESULTS)
    .map((r) => ({ id: r.id, title: r.title, updatedAt: r.updatedAt.toISOString() }));
}
