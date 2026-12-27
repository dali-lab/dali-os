import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { groupSlotsByDay, monthKey, monthOf, monthRange, shiftMonth, ymdIn, type Month } from "~/booking/lib/guest-time";
import type { SlotsResult } from "~/booking/lib/guest-api";
import type { Slot } from "~/booking/lib/types";

export type LoadSlots = (from: Date, to: Date) => Promise<SlotsResult>;

export function useAvailability({
  load,
  timezone,
  maxDaysAhead,
  resetKey,
}: {
  load: LoadSlots;
  timezone: string;
  maxDaysAhead: number;
  resetKey?: string | number;
}) {
  const [slots, setSlots] = useState<Map<string, Slot>>(new Map());
  const [ready, setReady] = useState(false);
  const [failed, setFailed] = useState(false);
  const [chosenMonth, setChosenMonth] = useState<Month | null>(null);
  const [chosenDay, setChosenDay] = useState<string | null>(null);
  const loaded = useRef(new Set<string>());
  const loadRef = useRef(load);
  loadRef.current = load;

  const today = ymdIn(new Date(), timezone);

  const ensureMonth = useCallback(
    async (m: Month): Promise<"found" | "none" | "failed"> => {
      const key = monthKey(m);
      const asked = loaded.current;
      if (asked.has(key)) return "none";
      asked.add(key);
      const range = monthRange(m, timezone, new Date());
      if (!range) return "none";
      const result = await loadRef.current(range.from, range.to);
      if (loaded.current !== asked) return "none";
      if ("slots" in result) {
        setSlots((prev) => {
          const next = new Map(prev);
          for (const slot of result.slots) next.set(slot.start, slot);
          return next;
        });
        return result.slots.length > 0 ? "found" : "none";
      }
      asked.delete(key);
      setFailed(true);
      return "failed";
    },
    [timezone],
  );

  useEffect(() => {
    loaded.current = new Set();
    setSlots(new Map());
    setReady(false);
    setFailed(false);
    setChosenMonth(null);
    setChosenDay(null);
    const current = monthOf(ymdIn(new Date(), timezone));
    let cancelled = false;
    const last = monthKey(monthOf(ymdIn(new Date(Date.now() + maxDaysAhead * 86_400_000), timezone)));
    void (async () => {
      let next = shiftMonth(current, 1);
      let results: string[] = await Promise.all([ensureMonth(current), ensureMonth(next)]);
      while (!cancelled && results.every((r) => r === "none") && monthKey(next) < last) {
        next = shiftMonth(next, 1);
        results = [await ensureMonth(next)];
      }
      if (!cancelled) setReady(true);
    })();
    return () => {
      cancelled = true;
    };
  }, [ensureMonth, timezone, maxDaysAhead, resetKey]);

  const byDay = useMemo(() => groupSlotsByDay([...slots.values()], timezone), [slots, timezone]);
  const days = useMemo(() => [...byDay.keys()].filter((d) => d >= today), [byDay, today]);
  const firstDay = days[0] ?? null;
  const activeDay = chosenDay && byDay.has(chosenDay) ? chosenDay : firstDay;
  const month = chosenMonth ?? (activeDay ? monthOf(activeDay) : monthOf(today));

  const goToMonth = (m: Month) => {
    setChosenMonth(m);
    void ensureMonth(m);
    void ensureMonth(shiftMonth(m, 1));
  };

  return {
    ready,
    failed,
    empty: ready && !failed && days.length === 0,
    byDay,
    days,
    activeDay,
    month,
    today,
    selectDay: (ymd: string) => {
      setChosenDay(ymd);
      setChosenMonth(monthOf(ymd));
    },
    goToMonth,
    reload: () => {
      loaded.current = new Set();
      setSlots(new Map());
      void ensureMonth(month);
      void ensureMonth(shiftMonth(month, 1));
    },
  };
}
