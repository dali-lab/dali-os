import { prisma } from "~/lib/db.server";
import { currentTerm } from "~/lib/roles";
import { APPLICATION_TZ } from "~/lib/timezone";
import { ymdFromDate } from "~/lib/timezone";
import {
  academicYearStartFor,
  academicYearTerms,
  buildYearColumns,
  type YearColumn,
} from "./year-columns";

export type YearOffering = {
  id: string;
  title: string;
  type: string;
  status: string;
  iconEmoji: string | null;
  startsOn: string | null;
  endsOn: string | null;
  sessions: { id: string; sequence: number; title: string | null; date: string }[];
};

export type EducationYearView = {
  academicYear: number;
  startsOn: string | null;
  endsOn: string | null;
  columns: YearColumn[];
  offerings: YearOffering[];
};

export async function loadEducationYearView(
  opts: { academicYear?: number; request?: Request } = {},
): Promise<EducationYearView> {
  const [terms, current] = await Promise.all([
    prisma.term.findMany({
      orderBy: { sortKey: "asc" },
      select: { id: true, code: true, year: true, season: true, startDate: true, endDate: true },
    }),
    opts.academicYear === undefined ? currentTerm(opts.request) : null,
  ]);
  const academicYear =
    opts.academicYear ?? (current ? academicYearStartFor(current) : new Date().getUTCFullYear());
  const inYear = academicYearTerms(terms, academicYear);
  const columns = buildYearColumns(inYear);
  if (columns.length === 0) return { academicYear, startsOn: null, endsOn: null, columns, offerings: [] };

  const startsOn = columns[0]!.startsOn;
  const endsOn = columns[columns.length - 1]!.endsOn;
  const from = new Date(`${startsOn}T00:00:00Z`);
  const to = new Date(`${endsOn}T23:59:59.999Z`);
  const rows = await prisma.educationOffering.findMany({
    where: {
      status: { not: "Archived" },
      OR: [
        { startsAt: { lte: to }, endsAt: { gte: from } },
        { sessions: { some: { datetime: { gte: from, lte: to } } } },
      ],
    },
    orderBy: [{ startsAt: "asc" }, { title: "asc" }],
    select: {
      id: true,
      title: true,
      type: true,
      status: true,
      iconEmoji: true,
      startsAt: true,
      endsAt: true,
      sessions: {
        orderBy: { datetime: "asc" },
        select: { id: true, sequence: true, title: true, datetime: true },
      },
    },
  });
  const ymd = (d: Date) => ymdFromDate(d, APPLICATION_TZ);
  return {
    academicYear,
    startsOn,
    endsOn,
    columns,
    offerings: rows.map((o) => ({
      id: o.id,
      title: o.title,
      type: o.type,
      status: o.status,
      iconEmoji: o.iconEmoji,
      startsOn: o.startsAt ? ymd(o.startsAt) : null,
      endsOn: o.endsAt ? ymd(o.endsAt) : null,
      sessions: o.sessions.map((s) => ({ id: s.id, sequence: s.sequence, title: s.title, date: ymd(s.datetime) })),
    })),
  };
}
