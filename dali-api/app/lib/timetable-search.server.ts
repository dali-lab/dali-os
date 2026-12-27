import type { CourseHitDTO } from "~/calendar/lib/types";
import { parseInstructors, parseSessions, type OfferingLevel } from "~/calendar/lib/offering";

export const COURSE_HIT_SELECT = {
  crn: true,
  subject: true,
  number: true,
  section: true,
  title: true,
  shortTitle: true,
  level: true,
  sectionType: true,
  periodCode: true,
  periodText: true,
  building: true,
  room: true,
  instructor: true,
  instructors: true,
  crosslist: true,
  description: true,
  prerequisites: true,
  distributive: true,
  distributives: true,
  worldCulture: true,
  sessions: true,
  startDate: true,
  endDate: true,
  enrollLimit: true,
} as const;

type CourseHitRow = {
  crn: string;
  subject: string;
  number: string;
  section: string;
  title: string;
  shortTitle: string | null;
  level: string | null;
  sectionType: string | null;
  periodCode: string | null;
  periodText: string | null;
  building: string | null;
  room: string | null;
  instructor: string | null;
  instructors: unknown;
  crosslist: string | null;
  description: string | null;
  prerequisites: string | null;
  distributive: string | null;
  distributives: string[];
  worldCulture: string | null;
  sessions: unknown;
  startDate: Date | null;
  endDate: Date | null;
  enrollLimit: number | null;
};

export function toCourseHit(row: CourseHitRow): CourseHitDTO {
  return {
    ...row,
    level: row.level === "Undergrad" || row.level === "Grad" ? (row.level as OfferingLevel) : null,
    instructors: parseInstructors(row.instructors),
    sessions: parseSessions(row.sessions),
    startDate: row.startDate?.toISOString() ?? null,
    endDate: row.endDate?.toISOString() ?? null,
  };
}
