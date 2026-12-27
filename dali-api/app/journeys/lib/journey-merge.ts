import { moduleTitle, sameContent } from "./journey";
import type { JourneyContent, JourneyModule, LessonPage } from "./types";

export type ConflictPath =
  | { scope: "journey"; field: "title" | "description" | "recommended" | "order" }
  | { scope: "module"; moduleId: string; field: string }
  | { scope: "page"; moduleId: string; pageId: string }
  | { scope: "presence"; moduleId: string };

export interface MergeConflict {
  id: string;
  label: string;
  path: ConflictPath;
  mine: unknown;
  theirs: unknown;
}

export interface MergeResult {
  /** Everything both sides agree on, with each conflict resolved to theirs. */
  merged: JourneyContent;
  conflicts: MergeConflict[];
}

type Pick = { value: unknown; conflict: boolean };

function pick3(base: unknown, mine: unknown, theirs: unknown): Pick {
  if (sameContent(mine, theirs)) return { value: mine, conflict: false };
  if (sameContent(base, mine)) return { value: theirs, conflict: false };
  if (sameContent(base, theirs)) return { value: mine, conflict: false };
  return { value: theirs, conflict: true };
}

const MODULE_FIELDS = ["title", "summary", "duration", "position", "slides", "deck", "lab", "studio", "quiz"] as const;
const FIELD_LABELS: Record<string, string> = {
  title: "title",
  summary: "summary",
  duration: "estimated time",
  position: "position on the map",
  slides: "slides",
  deck: "Drive deck",
  lab: "lab",
  studio: "lab",
  quiz: "quiz",
};

function mergeIds(base: string[], mine: string[], theirs: string[], keep: (id: string) => boolean) {
  const survivors = new Set([...theirs, ...mine].filter(keep));
  const order = (ids: string[]) => ids.filter((id) => survivors.has(id));
  const picked = pick3(order(base), order(mine), order(theirs)).value as string[];
  const rest = [...survivors].filter((id) => !picked.includes(id));
  return [...picked, ...rest];
}

function mergeSet(base: string[], mine: string[], theirs: string[]): string[] {
  const b = new Set(base);
  const m = new Set(mine);
  const t = new Set(theirs);
  const keep = (id: string) => (m.has(id) && t.has(id)) || (m.has(id) && !b.has(id)) || (t.has(id) && !b.has(id));
  const ordered = [...theirs, ...mine.filter((id) => !t.has(id))];
  return ordered.filter(keep);
}

function mergePages(
  moduleId: string,
  label: string,
  base: LessonPage[],
  mine: LessonPage[],
  theirs: LessonPage[],
  conflicts: MergeConflict[],
): LessonPage[] {
  const by = (pages: LessonPage[]) => new Map(pages.map((p) => [p.id, p]));
  const [b, m, t] = [by(base), by(mine), by(theirs)];
  const out = new Map<string, LessonPage>();
  for (const id of new Set([...t.keys(), ...m.keys()])) {
    const bp = b.get(id);
    const mp = m.get(id);
    const tp = t.get(id);
    const picked = pick3(bp, mp, tp);
    if (picked.conflict) {
      conflicts.push({
        id: `page:${moduleId}:${id}`,
        label: `${label}, page “${(mp ?? tp)?.title?.trim() || "Untitled page"}”`,
        path: { scope: "page", moduleId, pageId: id },
        mine: mp,
        theirs: tp,
      });
    }
    if (picked.value) out.set(id, picked.value as LessonPage);
  }
  const ids = mergeIds(
    base.map((p) => p.id),
    mine.map((p) => p.id),
    theirs.map((p) => p.id),
    (id) => out.has(id),
  );
  return ids.map((id) => out.get(id)!);
}

function mergeModule(
  base: JourneyModule | undefined,
  mine: JourneyModule,
  theirs: JourneyModule,
  conflicts: MergeConflict[],
): JourneyModule {
  const label = `“${moduleTitle(theirs)}”`;
  const result: Record<string, unknown> = { id: theirs.id };
  for (const field of MODULE_FIELDS) {
    const picked = pick3(base?.[field], mine[field], theirs[field]);
    if (picked.conflict) {
      conflicts.push({
        id: `module:${theirs.id}:${field}`,
        label: `${label} ${FIELD_LABELS[field]}`,
        path: { scope: "module", moduleId: theirs.id, field },
        mine: mine[field],
        theirs: theirs[field],
      });
    }
    if (picked.value !== undefined) result[field] = picked.value;
  }
  result.dependsOn = mergeSet(base?.dependsOn ?? [], mine.dependsOn, theirs.dependsOn);
  result.pages = mergePages(theirs.id, label, base?.pages ?? [], mine.pages, theirs.pages, conflicts);
  return result as unknown as JourneyModule;
}

/** A three-way merge of two edits of the same journey, down to a module's fields and a page at a time. */
export function mergeJourney(base: JourneyContent, mine: JourneyContent, theirs: JourneyContent): MergeResult {
  const conflicts: MergeConflict[] = [];
  const merged: Record<string, unknown> = {};

  for (const field of ["title", "description", "recommended"] as const) {
    const picked = pick3(base[field], mine[field], theirs[field]);
    if (picked.conflict) {
      conflicts.push({
        id: `journey:${field}`,
        label: `The journey ${field}`,
        path: { scope: "journey", field },
        mine: mine[field],
        theirs: theirs[field],
      });
    }
    if (picked.value !== undefined) merged[field] = picked.value;
  }

  const by = (j: JourneyContent) => new Map(j.modules.map((m) => [m.id, m]));
  const [b, m, t] = [by(base), by(mine), by(theirs)];
  const out = new Map<string, JourneyModule>();
  for (const id of new Set([...t.keys(), ...m.keys()])) {
    const bm = b.get(id);
    const mm = m.get(id);
    const tm = t.get(id);
    if (mm && tm) {
      out.set(id, mergeModule(bm, mm, tm, conflicts));
    } else if (!bm) {
      out.set(id, (mm ?? tm)!);
    } else if (mm && !sameContent(bm, mm)) {
      conflicts.push({
        id: `presence:${id}`,
        label: `“${moduleTitle(mm)}” (deleted by someone else, edited by you)`,
        path: { scope: "presence", moduleId: id },
        mine: mm,
        theirs: undefined,
      });
    } else if (tm && !sameContent(bm, tm)) {
      conflicts.push({
        id: `presence:${id}`,
        label: `“${moduleTitle(tm)}” (deleted by you, edited by someone else)`,
        path: { scope: "presence", moduleId: id },
        mine: undefined,
        theirs: tm,
      });
      out.set(id, tm);
    }
  }
  const ids = mergeIds(
    base.modules.map((x) => x.id),
    mine.modules.map((x) => x.id),
    theirs.modules.map((x) => x.id),
    (id) => out.has(id),
  );
  merged.modules = ids.map((id) => out.get(id)!);
  const survivingIds = new Set(ids);
  for (const mod of merged.modules as JourneyModule[]) {
    mod.dependsOn = mod.dependsOn.filter((d) => survivingIds.has(d));
  }
  return { merged: merged as unknown as JourneyContent, conflicts };
}

/** Takes the viewer's side for the listed conflicts, leaving the rest on the other person's. */
export function resolveConflicts(merged: JourneyContent, conflicts: MergeConflict[], keepMine: ReadonlySet<string>): JourneyContent {
  let out: JourneyContent = { ...merged, modules: merged.modules.map((m) => ({ ...m })) };
  for (const c of conflicts) {
    if (!keepMine.has(c.id)) continue;
    const p = c.path;
    if (p.scope === "journey") {
      const next = { ...out } as Record<string, unknown>;
      if (c.mine === undefined) delete next[p.field];
      else next[p.field] = c.mine;
      out = next as unknown as JourneyContent;
    } else if (p.scope === "presence") {
      out = {
        ...out,
        modules: c.mine ? [...out.modules.filter((m) => m.id !== p.moduleId), c.mine as JourneyModule] : out.modules.filter((m) => m.id !== p.moduleId),
      };
    } else if (p.scope === "module") {
      out = {
        ...out,
        modules: out.modules.map((m) => {
          if (m.id !== p.moduleId) return m;
          const next = { ...m } as unknown as Record<string, unknown>;
          if (c.mine === undefined) delete next[p.field];
          else next[p.field] = c.mine;
          return next as unknown as JourneyModule;
        }),
      };
    } else {
      out = {
        ...out,
        modules: out.modules.map((m) => {
          if (m.id !== p.moduleId) return m;
          const rest = m.pages.filter((pg) => pg.id !== p.pageId);
          return { ...m, pages: c.mine ? [...rest, c.mine as LessonPage] : rest };
        }),
      };
    }
  }
  return out;
}
