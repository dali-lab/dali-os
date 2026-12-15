import { DAY_MS, utcDayMs } from "~/lib/lab-weeks.shared";

export type YearTerm = { id: string; code: string; year: number; season: string; startDate: Date; endDate: Date };

export type YearColumn = {
  key: string;
  kind: "Term" | "Interim";
  label: string;
  termId: string | null;
  startsOn: string;
  endsOn: string;
};

const day = (ms: number) => new Date(ms).toISOString().slice(0, 10);

export function academicYearStartFor(term: { year: number; season: string }): number {
  return term.season === "F" ? term.year : term.year - 1;
}

export function academicYearTerms<T extends YearTerm>(terms: readonly T[], startYear: number): T[] {
  return terms
    .filter((t) => (t.season === "F" && t.year === startYear) || (t.season !== "F" && t.year === startYear + 1))
    .sort((a, b) => a.startDate.getTime() - b.startDate.getTime());
}

export function buildYearColumns(terms: readonly YearTerm[]): YearColumn[] {
  const ordered = [...terms].sort((a, b) => a.startDate.getTime() - b.startDate.getTime());
  const columns: YearColumn[] = [];
  ordered.forEach((term, i) => {
    const start = utcDayMs(term.startDate.getTime());
    const end = utcDayMs(term.endDate.getTime());
    const previous = ordered[i - 1];
    if (previous) {
      const gapStart = utcDayMs(previous.endDate.getTime()) + DAY_MS;
      if (gapStart < start) {
        columns.push({
          key: `interim:${previous.id}:${term.id}`,
          kind: "Interim",
          label: "Interim",
          termId: null,
          startsOn: day(gapStart),
          endsOn: day(start - DAY_MS),
        });
      }
    }
    columns.push({ key: `term:${term.id}`, kind: "Term", label: term.code, termId: term.id, startsOn: day(start), endsOn: day(end) });
  });
  return columns;
}

export function columnForDay(columns: readonly YearColumn[], ymd: string): YearColumn | null {
  return columns.find((c) => ymd >= c.startsOn && ymd <= c.endsOn) ?? null;
}
