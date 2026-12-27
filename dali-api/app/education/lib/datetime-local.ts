import { APPLICATION_TZ, getZonedParts } from "~/lib/timezone";

export function toDatetimeLocal(
  value: string | Date | null | undefined,
  timeZone: string = APPLICATION_TZ,
): string {
  if (!value) return "";
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return "";
  const { year, month, day, hour, minute } = getZonedParts(d, timeZone);
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${year}-${pad(month)}-${pad(day)}T${pad(hour)}:${pad(minute)}`;
}
