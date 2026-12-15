import { SLOTS, type Slot } from "./form-slots";
import {
  bindingState,
  computeCounts,
  isRosterSlot,
  loadExpectedRoster,
  loadSlotBindings,
  pickCollecting,
} from "./term-forms.server";

export const CLOSING_SOON_MS = 3 * 24 * 60 * 60_000;

export type TermFormsNeedsCoreItem = {
  kind: "level-up-undecided" | "closing-soon" | "closed-missing";
  slot: Slot;
  slotLabel: string;
  term: { id: string; code: string };
  count: number;
  text: string;
  href: string;
};

const people = (n: number) => (n === 1 ? "1 member" : `${n} members`);

/** Everything Core has to act on across every term with a cycle. `count` is the badge. */
export async function loadTermFormsNeedsCore(
  now = new Date(),
): Promise<{ count: number; items: TermFormsNeedsCoreItem[] }> {
  const bindings = await loadSlotBindings();
  let rosterPromise: Promise<string[]> | null = null;
  const roster = { get: () => (rosterPromise ??= loadExpectedRoster()) };

  const items: TermFormsNeedsCoreItem[] = [];
  for (const b of [...bindings].sort((a, c) => a.term.sortKey - c.term.sortKey)) {
    const slot = b.slot as Slot;
    const base = {
      slot,
      slotLabel: SLOTS[slot],
      term: { id: b.term.id, code: b.term.code },
      href: `/core/term-forms/${slot}?term=${b.term.id}`,
    };

    if (slot === "level-up") {
      const state = bindingState(b, pickCollecting(bindings, slot)?.id === b.id, now);
      const pending = (await computeCounts(b, state, roster)).levelUp?.pending ?? 0;
      if (pending > 0) {
        items.push({
          ...base,
          kind: "level-up-undecided",
          count: pending,
          text: `${pending} level-up ${pending === 1 ? "request" : "requests"} for ${b.term.code} to decide`,
        });
      }
      continue;
    }

    if (!isRosterSlot(slot) || pickCollecting(bindings, slot)?.id !== b.id) continue;
    const state = bindingState(b, true, now);
    const missing = (await computeCounts(b, state, roster)).missing ?? 0;
    if (missing === 0) continue;

    if (state === "open" && b.closesAt && b.closesAt.getTime() - now.getTime() <= CLOSING_SOON_MS) {
      items.push({
        ...base,
        kind: "closing-soon",
        count: 1,
        text: `${SLOTS[slot]} for ${b.term.code} closes soon with ${people(missing)} missing`,
      });
    } else if (state === "closed" && b.closedAt && b.term.endDate >= now) {
      items.push({
        ...base,
        kind: "closed-missing",
        count: 1,
        text: `${SLOTS[slot]} for ${b.term.code} closed with ${people(missing)} missing`,
      });
    }
  }
  return { count: items.reduce((sum, i) => sum + i.count, 0), items };
}
