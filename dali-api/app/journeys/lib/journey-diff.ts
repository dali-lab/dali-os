import { moduleTitle, sameContent } from "./journey";
import type { JourneyContent, JourneyModule } from "./types";

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
const quote = (s: string) => `“${s}”`;

function describeModule(prev: JourneyModule, next: JourneyModule): string[] {
  const name = quote(moduleTitle(next));
  const out: string[] = [];
  if (prev.title !== next.title) out.push(`Renamed ${quote(moduleTitle(prev))} to ${name}`);
  if (prev.summary !== next.summary) out.push(`Edited the summary of ${name}`);
  if (prev.duration !== next.duration) out.push(`Changed the time for ${name}`);
  if (!sameContent([...prev.dependsOn].sort(), [...next.dependsOn].sort())) out.push(`Changed what ${name} requires`);

  const prevPages = new Map(prev.pages.map((p) => [p.id, p]));
  const nextIds = new Set(next.pages.map((p) => p.id));
  const added = next.pages.filter((p) => !prevPages.has(p.id)).length;
  const removed = prev.pages.filter((p) => !nextIds.has(p.id)).length;
  const edited = next.pages.filter((p) => prevPages.has(p.id) && !sameContent(prevPages.get(p.id), p)).length;
  if (added) out.push(`Added ${plural(added, "page")} to ${name}`);
  if (removed) out.push(`Removed ${plural(removed, "page")} from ${name}`);
  if (edited) out.push(`Edited ${plural(edited, "page")} in ${name}`);

  const part = (label: string, a: unknown, b: unknown) => {
    if (sameContent(a, b)) return;
    out.push(a === undefined ? `Added a ${label} to ${name}` : b === undefined ? `Removed the ${label} from ${name}` : `Changed the ${label} in ${name}`);
  };
  part("slides", prev.slides?.length ? prev.slides : undefined, next.slides?.length ? next.slides : undefined);
  if (prev.deck?.pageId !== next.deck?.pageId) {
    out.push(
      !prev.deck
        ? `Linked the Drive deck ${quote(next.deck!.title)} to ${name}`
        : !next.deck
          ? `Unlinked the Drive deck from ${name}`
          : `Linked the Drive deck ${quote(next.deck.title)} to ${name} in place of ${quote(prev.deck.title)}`,
    );
  } else if (prev.deck?.copy && next.deck?.copy && !sameContent(prev.deck.copy, next.deck.copy)) {
    out.push(`Updated the copy of the Drive deck in ${name}`);
  }
  part("lab", prev.lab ?? prev.studio, next.lab ?? next.studio);
  part("quiz", prev.quiz, next.quiz);
  return out;
}

/** A plain list of what changed between two versions of a journey, for the history panel. */
export function describeChanges(prev: JourneyContent | null, next: JourneyContent): string[] {
  if (!prev) return [`Started with ${plural(next.modules.length, "module")}`];
  const out: string[] = [];
  if (prev.title !== next.title) out.push(`Renamed the journey to ${quote(next.title)}`);
  if (prev.description !== next.description) out.push("Edited the description");
  if (Boolean(prev.recommended) !== Boolean(next.recommended)) out.push(next.recommended ? "Marked as recommended" : "Removed the recommended mark");

  const before = new Map(prev.modules.map((m) => [m.id, m]));
  const after = new Map(next.modules.map((m) => [m.id, m]));
  for (const m of next.modules) {
    const old = before.get(m.id);
    if (!old) out.push(`Added the module ${quote(moduleTitle(m))}`);
    else out.push(...describeModule(old, m));
  }
  for (const m of prev.modules) if (!after.has(m.id)) out.push(`Removed the module ${quote(moduleTitle(m))}`);

  const kept = (j: JourneyContent) => j.modules.filter((m) => before.has(m.id) && after.has(m.id)).map((m) => m.id);
  if (!sameContent(kept(prev), kept(next))) out.push("Reordered the modules");
  return out;
}

export interface DraftChanges {
  added: { id: string; title: string }[];
  edited: { id: string; title: string }[];
  removed: { id: string; title: string }[];
  /** Changes to the journey around its modules, as short phrases. */
  other: string[];
}

const asLearnersGetIt = (m: JourneyModule, gone: ReadonlySet<string>) => ({
  ...m,
  position: null,
  dependsOn: m.dependsOn.filter((id) => !gone.has(id)).sort(),
  deck: m.deck && { pageId: m.deck.pageId },
});

/** What publishing would change, by module. `staleDecks` are live modules whose Drive deck changed since. */
export function draftChanges(live: JourneyContent, draft: JourneyContent, staleDecks: readonly string[] = []): DraftChanges {
  const name = (m: JourneyModule) => ({ id: m.id, title: moduleTitle(m) });
  const before = new Map(live.modules.map((m) => [m.id, m]));
  const after = new Set(draft.modules.map((m) => m.id));
  const gone = new Set(live.modules.filter((m) => !after.has(m.id)).map((m) => m.id));
  const kept = draft.modules.filter((m) => before.has(m.id));
  const other: string[] = [];
  if (live.title !== draft.title) other.push("Name");
  if (live.description !== draft.description) other.push("Description");
  if (Boolean(live.recommended) !== Boolean(draft.recommended)) other.push(draft.recommended ? "Now recommended" : "No longer recommended");
  if (!sameContent(live.modules.filter((m) => after.has(m.id)).map((m) => m.id), kept.map((m) => m.id))) other.push("Module order");
  if (kept.some((m) => !sameContent(m.position, before.get(m.id)!.position))) other.push("Map layout");
  return {
    added: draft.modules.filter((m) => !before.has(m.id)).map(name),
    edited: kept
      .filter((m) => staleDecks.includes(m.id) || !sameContent(asLearnersGetIt(m, gone), asLearnersGetIt(before.get(m.id)!, gone)))
      .map(name),
    removed: live.modules.filter((m) => gone.has(m.id)).map(name),
    other,
  };
}

export function countChanges(c: DraftChanges): number {
  return c.added.length + c.edited.length + c.removed.length + c.other.length;
}

/** "1 module added, 1 edited and 1 removed" */
export function sayChanges(c: DraftChanges): string {
  const parts: string[] = [];
  const say = (n: number, verb: string) => n && parts.push(parts.length ? `${n} ${verb}` : `${plural(n, "module")} ${verb}`);
  say(c.added.length, "added");
  say(c.edited.length, "edited");
  say(c.removed.length, "removed");
  if (c.other.length) parts.push(`${plural(c.other.length, "change")} to the journey itself`);
  return parts.length > 1 ? `${parts.slice(0, -1).join(", ")} and ${parts.at(-1)}` : (parts[0] ?? "");
}
