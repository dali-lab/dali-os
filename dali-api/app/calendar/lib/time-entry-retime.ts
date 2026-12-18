import { useDialog } from "~/components/ui/dialog";
import { getZonedYMD, zonedWallTimeUtc } from "~/lib/timezone";
import { formatHourMinute } from "~/calendar/lib/event-block";
import { useSubmitBackground } from "~/calendar/lib/background-submissions";
import { newPendingId, usePendingSubmissions } from "~/calendar/lib/pending-submissions";
import type { GridDay } from "~/calendar/lib/layers";
import type { TimeEntryDTO } from "~/calendar/lib/types";

export type Ymd = { year: number; month: number; day: number };

/** The wall-clock date a grid drag lands on: the target column when the drag
 *  crossed to another day, else the item's own start day. */
export function dropYmd(days: GridDay[], timezone: string, fallbackIso: string, dayIdx?: number): Ymd {
  const col = dayIdx != null ? days[dayIdx] : undefined;
  if (col)
    return { year: col.dateUtc.getUTCFullYear(), month: col.dateUtc.getUTCMonth() + 1, day: col.dateUtc.getUTCDate() };
  return getZonedYMD(new Date(fallbackIso), timezone);
}

export function wallHourIso({ year, month, day }: Ymd, hour: number, timezone: string): string {
  const mins = Math.round(hour * 60);
  return zonedWallTimeUtc(year, month, day, Math.floor(mins / 60), mins % 60, timezone).toISOString();
}

export function formatDropDate(iso: string, timezone: string): string {
  return new Date(iso).toLocaleDateString(undefined, {
    timeZone: timezone,
    weekday: "short",
    month: "short",
    day: "numeric",
  });
}

/** The update-time-entry fields for an entry dragged to new grid hours. */
export function retimeFields(id: string, ymd: Ymd, startHour: number, endHour: number, timezone: string) {
  const startTime = wallHourIso(ymd, startHour, timezone);
  const endTime = wallHourIso(ymd, endHour, timezone);
  const hours = Math.round(((Date.parse(endTime) - Date.parse(startTime)) / 3_600_000) * 100) / 100;
  const pad = (n: number) => String(n).padStart(2, "0");
  return {
    intent: "update-time-entry",
    id,
    startTime,
    endTime,
    date: `${ymd.year}-${pad(ymd.month)}-${pad(ymd.day)}`,
    hours: String(hours),
  };
}

/** Save a time entry dragged to new hours on the grid, after the member
 *  confirms. The block holds at the drop while the dialog is up and snaps
 *  back on cancel. */
export function useRetimeTimeEntry(days: GridDay[], timezone: string) {
  const { confirm } = useDialog();
  const pendingStore = usePendingSubmissions();
  const send = useSubmitBackground();
  return async (entry: TimeEntryDTO, startIso: string, startHour: number, endHour: number, dayIdx?: number) => {
    const fields = retimeFields(entry.id, dropYmd(days, timezone, startIso, dayIdx), startHour, endHour, timezone);
    const hold = pendingStore.register({ id: newPendingId("retime-hold"), fields });
    try {
      const ok = await confirm({
        title: "Change entry time?",
        description: `Change this entry to ${formatDropDate(fields.startTime, timezone)}, ${formatHourMinute(startHour)} to ${formatHourMinute(endHour)}?`,
        confirmLabel: "Change time",
      });
      if (ok) send(fields.intent, fields, { id: entry.id });
    } finally {
      hold();
    }
  };
}
