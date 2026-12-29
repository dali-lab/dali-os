import { haversineKm, NEARBY_KM, type Activity } from "~/members/lib/community";

export type MatchTerm = { code: string; sortKey: number };

export type MatchPerson = {
  id: string;
  isStudent: boolean;
  classYear: number | null;
  projects: { id: string; name: string; term: MatchTerm }[];
  coreTerms: MatchTerm[];
  domains: string[];
  majors: string[];
  hometown: string | null;
  /** Null unless they set a location themselves. */
  spot: { label: string; lat: number; lng: number } | null;
  openToCoffeeChats: boolean;
  activity: Activity;
};

export type MatchViewer = Omit<MatchPerson, "openToCoffeeChats" | "activity">;

export type Match = {
  score: number;
  reason: string | null;
  /** What the reason is about, so one project can't fill the top of the list. */
  group: string | null;
  /** They were in the lab in the same term as the viewer. */
  overlapped: boolean;
  /** They were on a project or Core together. */
  workedTogether: boolean;
  /** The score before current teammates are moved down the suggestions. */
  strength: number;
};

export const NO_MATCH: Match = {
  score: 0,
  reason: null,
  group: null,
  overlapped: false,
  workedTogether: false,
  strength: 0,
};

export const NEW_PERSON_EVERY = 5;
export const MAX_SAME_GROUP_IN_A_ROW = 3;

const TOGETHER_BASE = 10;
const CORE_TOGETHER = 7;
const CURRENT_TEAMMATE_FACTOR = 0.25;
// Shared background approaches this and never reaches it, so it can't outrank having worked together.
const BACKGROUND_CEILING = 8;
const BACKGROUND_HALFWAY = 6;

type Signal = { points: number; reason: string; group: string };

const normalize = (s: string) => s.trim().toLowerCase().replace(/\s+/g, " ");
const termOrdinal = (sortKey: number) => Math.floor(sortKey / 10) * 4 + (sortKey % 10);
const latest = (terms: MatchTerm[]) => terms.reduce((a, b) => (b.sortKey > a.sortKey ? b : a));

function sharedTerms(a: readonly MatchTerm[], b: readonly MatchTerm[]): MatchTerm[] {
  const theirs = new Set(b.map((t) => t.sortKey));
  const shared = new Map(a.filter((t) => theirs.has(t.sortKey)).map((t) => [t.sortKey, t]));
  return [...shared.values()].sort((x, y) => x.sortKey - y.sortKey);
}

const labTerms = (p: Pick<MatchPerson, "projects" | "coreTerms">) => [...p.projects.map((pr) => pr.term), ...p.coreTerms];

function withoutFutureTerms<T extends Pick<MatchPerson, "projects" | "coreTerms">>(p: T, current: number | null): T {
  if (current == null) return p;
  return {
    ...p,
    projects: p.projects.filter((pr) => pr.term.sortKey <= current),
    coreTerms: p.coreTerms.filter((t) => t.sortKey <= current),
  };
}

function projectSignals(p: MatchPerson, viewer: MatchViewer, current: number | null) {
  const together: { id: string; name: string; terms: MatchTerm[] }[] = [];
  const apart: Signal[] = [];
  for (const id of new Set(p.projects.map((pr) => pr.id))) {
    const theirs = p.projects.filter((pr) => pr.id === id);
    const mine = viewer.projects.filter((pr) => pr.id === id);
    if (mine.length === 0) continue;
    const name = theirs[0].name;
    const terms = sharedTerms(theirs.map((pr) => pr.term), mine.map((pr) => pr.term));
    if (terms.length > 0) {
      together.push({ id, name, terms });
      continue;
    }
    const gap = Math.min(
      ...theirs.flatMap((t) => mine.map((m) => Math.abs(termOrdinal(t.term.sortKey) - termOrdinal(m.term.sortKey)))),
    );
    apart.push({
      points: Math.max(2, 5 - gap / 8),
      reason: `Also on ${name}, ${latest(theirs.map((pr) => pr.term)).code}`,
      group: `project:${id}`,
    });
  }
  if (together.length === 0) return { together: null, now: false, apart };
  const top = together.reduce((a, b) => (latest(b.terms).sortKey > latest(a.terms).sortKey ? b : a));
  const last = latest(top.terms);
  const now = last.sortKey === current;
  const termCount = together.reduce((n, t) => n + t.terms.length, 0);
  const signal: Signal = {
    points: TOGETHER_BASE + Math.min(4, 2 * (termCount - 1)),
    reason: now ? `On ${top.name} with you now` : `You worked on ${top.name} together, ${last.code}`,
    group: `project:${top.id}`,
  };
  return { together: signal, now, apart };
}

/** `domainShare` is how much of the lab has each domain, 0 to 1. */
export function matchPerson(
  person: MatchPerson,
  viewerAllTerms: MatchViewer,
  domainShare: ReadonlyMap<string, number>,
  currentSortKey: number | null,
): Match {
  const p = withoutFutureTerms(person, currentSortKey);
  const viewer = withoutFutureTerms(viewerAllTerms, currentSortKey);
  const worked: Signal[] = [];
  const { together, now: onProjectNow, apart } = projectSignals(p, viewer, currentSortKey);
  if (together) worked.push(together);

  const coreTerms = sharedTerms(p.coreTerms, viewer.coreTerms);
  const onCoreNow = coreTerms.some((t) => t.sortKey === currentSortKey);
  if (coreTerms.length > 0) {
    worked.push({
      points: CORE_TOGETHER,
      reason: onCoreNow ? "On Core with you now" : `On Core with you, ${latest(coreTerms).code}`,
      group: "core",
    });
  }

  const background: Signal[] = [...apart];
  if (p.classYear != null && viewer.classYear != null) {
    const apartBy = Math.abs(p.classYear - viewer.classYear);
    if (apartBy === 0) background.push({ points: 4, reason: "Your class", group: "class" });
    if (apartBy === 1) background.push({ points: 1, reason: "One class year apart", group: "class" });
  }

  const overlap = sharedTerms(labTerms(p), labTerms(viewer));
  if (overlap.length > 0) {
    const [first, last] = [overlap[0].code, overlap[overlap.length - 1].code];
    background.push({
      points: Math.min(3, overlap.length),
      reason: `In the lab with you, ${first === last ? first : `${first} to ${last}`}`,
      group: "overlap",
    });
  }

  const domains = p.domains
    .filter((d) => viewer.domains.includes(d))
    .sort((a, b) => (domainShare.get(a) ?? 0) - (domainShare.get(b) ?? 0));
  if (domains.length > 0) {
    background.push({
      points: 3 - 2 * (domainShare.get(domains[0]) ?? 0),
      reason: `Also in ${domains[0]}`,
      group: `domain:${domains[0]}`,
    });
  }

  const viewerMajors = new Set(viewer.majors.map(normalize));
  const major = p.majors.find((m) => normalize(m) && viewerMajors.has(normalize(m)));
  if (major) {
    background.push({
      points: 2,
      reason: `Also ${p.isStudent ? "studying" : "studied"} ${major.trim()}`,
      group: "major",
    });
  }

  if (p.hometown?.trim() && viewer.hometown && normalize(p.hometown) === normalize(viewer.hometown)) {
    background.push({ points: 2, reason: `Also from ${p.hometown.trim()}`, group: "hometown" });
  }

  if (p.spot && viewer.spot && haversineKm(p.spot, viewer.spot) <= NEARBY_KM) {
    background.push({ points: 3, reason: `Near you in ${p.spot.label}`, group: "nearby" });
  }

  const signals = [...worked, ...background];
  if (signals.length === 0) return NO_MATCH;

  let extra = background.reduce((sum, s) => sum + s.points, 0);
  if (viewer.isStudent && !p.isStudent) extra += 3;
  if (p.openToCoffeeChats) extra += 1;
  if (p.activity) extra += 1;
  const total =
    worked.reduce((sum, s) => sum + s.points, 0) + (BACKGROUND_CEILING * extra) / (extra + BACKGROUND_HALFWAY);

  const strongest = signals.reduce((a, b) => (b.points > a.points ? b : a));
  const currentReason = onProjectNow ? together : onCoreNow ? worked[worked.length - 1] : null;
  const shown = currentReason ?? strongest;
  return {
    score: currentReason ? total * CURRENT_TEAMMATE_FACTOR : total,
    reason: shown.reason,
    group: shown.group,
    overlapped: overlap.length > 0,
    workedTogether: worked.length > 0,
    strength: total,
  };
}

/** Why an event is worth a look. Guests are only counted here, never named. */
export function eventReason(e: {
  host: { firstName: string; match: Match } | null;
  guests: readonly Match[];
  nearViewer: boolean;
}): string | null {
  const hostReason =
    e.host?.match.reason && e.host.match.group !== "nearby" ? `${e.host.firstName} is hosting · ${e.host.match.reason}` : null;
  if (hostReason && e.host?.match.workedTogether) return hostReason;
  const worked = e.guests.filter((g) => g.workedTogether).length;
  if (worked > 0) return `${worked} ${worked === 1 ? "person" : "people"} you worked with ${worked === 1 ? "is" : "are"} going`;
  return e.nearViewer ? "Near you" : hostReason;
}

function shuffleKey(text: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 0x01000193);
  h = Math.imul(h ^ (h >>> 16), 0x85ebca6b);
  return (h ^ (h >>> 13)) >>> 0;
}

/** Best first, with someone new to the viewer at least every fifth place and no long run about one project. */
export function rankMatches<T extends { id: string; match: Match }>(
  items: readonly T[],
  viewerId: string,
  now: Date,
): T[] {
  const seed = `${viewerId}:${now.toISOString().slice(0, 10)}:`;
  const keys = new Map(items.map((i) => [i.id, shuffleKey(seed + i.id)]));
  const sorted = [...items].sort((a, b) => b.match.score - a.match.score || keys.get(a.id)! - keys.get(b.id)!);
  const waiting = sorted.filter((i) => i.match.reason != null);
  const ranked: T[] = [];
  while (waiting.length > 0) {
    let index = 0;
    const recent = ranked.slice(1 - NEW_PERSON_EVERY);
    const newIndex = waiting.findIndex((i) => !i.match.overlapped);
    if (newIndex > 0 && recent.length === NEW_PERSON_EVERY - 1 && recent.every((i) => i.match.overlapped)) {
      index = newIndex;
    } else {
      const run = ranked.slice(-MAX_SAME_GROUP_IN_A_ROW);
      const { group, score } = waiting[0].match;
      if (run.length === MAX_SAME_GROUP_IN_A_ROW && run.every((i) => i.match.group === group)) {
        const other = waiting.findIndex((i) => i.match.group !== group && i.match.score >= score / 2);
        if (other > 0) index = other;
      }
    }
    ranked.push(...waiting.splice(index, 1));
  }
  return [...ranked, ...sorted.filter((i) => i.match.reason == null)];
}
