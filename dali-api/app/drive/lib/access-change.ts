export type AccessAudience = { label: string; count?: number };
export type AccessEntry = AccessAudience & { key: string };

export type AccessChange = {
  changes: boolean;
  /** The move crosses into another space, not just another folder. */
  crossSpace: boolean;
  gains: AccessAudience[];
  loses: AccessAudience[];
  keeps: AccessAudience[];
};

const bare = ({ label, count }: AccessEntry): AccessAudience => (count === undefined ? { label } : { label, count });

function unique(entries: AccessEntry[]): AccessEntry[] {
  const seen = new Set<string>();
  return entries.filter((e) => !seen.has(e.key) && seen.add(e.key));
}

/**
 * Who gains and who loses access when an item goes from one container to another. `from` and `to` are what the
 * two containers give anything inside them (space audience, folder shares, general access); `own` travels with
 * the item (its owner and direct shares) and is never gained or lost.
 */
export function diffAccess({
  from,
  to,
  own,
  crossSpace,
}: {
  from: AccessEntry[];
  to: AccessEntry[];
  own: AccessEntry[];
  crossSpace: boolean;
}): AccessChange {
  const ownKeys = new Set(own.map((e) => e.key));
  const fromKeys = new Set(from.map((e) => e.key));
  const toKeys = new Set(to.map((e) => e.key));
  const gains = unique(to.filter((e) => !fromKeys.has(e.key) && !ownKeys.has(e.key)));
  const loses = unique(from.filter((e) => !toKeys.has(e.key) && !ownKeys.has(e.key)));
  const keeps = unique([...own, ...from.filter((e) => toKeys.has(e.key))]);
  return {
    changes: gains.length > 0 || loses.length > 0,
    crossSpace,
    gains: gains.map(bare),
    loses: loses.map(bare),
    keeps: keeps.map(bare),
  };
}

/** One preview for a selection: every audience that any item gains or loses, and those every item keeps. */
export function mergeChanges(changes: AccessChange[]): AccessChange {
  const pick = (bucket: "gains" | "loses" | "keeps") => {
    const seen = new Set<string>();
    return changes.flatMap((c) => c[bucket]).filter((a) => !seen.has(a.label) && seen.add(a.label));
  };
  const gains = pick("gains");
  const loses = pick("loses");
  const moved = new Set([...gains, ...loses].map((a) => a.label));
  return {
    changes: changes.some((c) => c.changes),
    crossSpace: changes.some((c) => c.crossSpace),
    gains,
    loses,
    keeps: pick("keeps").filter((a) => !moved.has(a.label)),
  };
}

export const NO_ACCESS_CHANGE: AccessChange = { changes: false, crossSpace: false, gains: [], loses: [], keeps: [] };

/** The line under the confirm's title. */
export function accessChangeLine(change: Pick<AccessChange, "crossSpace">): string {
  return change.crossSpace
    ? "It's moving to another space, so who can see it will change."
    : "Who can see it will change.";
}
