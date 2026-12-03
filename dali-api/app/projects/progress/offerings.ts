import type { SelectOption } from "~/components/ui/floating";
import { utcDayMs } from "~/lib/lab-weeks.shared";
import type { OfferingOption } from "~/projects/lib/task-board";

export const NO_OFFERING = "none";

export const OFFERING_TYPE_LABELS: Record<string, string> = {
  Miniseries: "Miniseries",
  Workshop: "Workshop",
  Fellowship: "Fellowship",
};

export function offeringTypeLabel(type: string): string {
  return OFFERING_TYPE_LABELS[type] ?? type;
}

export function ymdToMs(ymd: string): number {
  return Date.parse(`${ymd}T00:00:00Z`);
}

export function offeringNames(offerings: readonly Pick<OfferingOption, "id" | "name">[] | undefined): Map<string, string> {
  return new Map((offerings ?? []).map((o) => [o.id, o.name]));
}

export function thisTermOfferings(offerings: readonly OfferingOption[] | undefined): OfferingOption[] {
  return (offerings ?? []).filter((o) => o.thisTerm);
}

export function offeringPickerOptions(
  offerings: readonly OfferingOption[] | undefined,
  selectedId?: string | null,
): SelectOption[] {
  const list = thisTermOfferings(offerings);
  const selected = selectedId ? (offerings ?? []).find((o) => o.id === selectedId) : undefined;
  const shown = selected && !list.some((o) => o.id === selected.id) ? [...list, selected] : list;
  return [
    { value: NO_OFFERING, label: "No offering" },
    ...shown.map((o) => ({ value: o.id, label: o.name, description: offeringTypeLabel(o.type) })),
  ];
}

export function nextSessionMs(sessions: readonly string[], todayMs: number): number | null {
  const today = utcDayMs(todayMs);
  const next = sessions.map(ymdToMs).find((ms) => ms >= today);
  return next ?? null;
}

export function sessionCounts(sessions: readonly string[], todayMs: number): { held: number; upcoming: number } {
  const today = utcDayMs(todayMs);
  const held = sessions.filter((s) => ymdToMs(s) < today).length;
  return { held, upcoming: sessions.length - held };
}

export function openTaskCount<T extends { status: string; offeringId: string | null }>(
  tasks: readonly T[],
  offeringId: string | null,
): number {
  return tasks.filter((t) => t.offeringId === offeringId && t.status !== "Done" && t.status !== "Cancelled").length;
}

export function openTasksLabel(count: number): string {
  return `${count} open ${count === 1 ? "task" : "tasks"}`;
}
