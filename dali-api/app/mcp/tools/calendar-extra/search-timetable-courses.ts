// MCP `search_timetable_courses` — search the Dartmouth timetable course cache.
// Requires `mcp:read` scope.

import { prisma } from "~/lib/db.server";
import { McpInvalidError } from "../../registry";
import { COURSE_HIT_SELECT, toCourseHit } from "~/lib/timetable-search.server";
import { offsetPage, offsetWindow, pageProps, type PageArgs } from "../../pagination";

const PAGE_LIMITS = { defaultLimit: 20, maxLimit: 100 };

export const SEARCH_TIMETABLE_COURSES_DEF = {
  name: "search_timetable_courses",
  description:
    "Search the Dartmouth timetable course cache for a given term. Returns matching Dartmouth Undergrad and Grad course sections with full title, description, prerequisites, distributives, instructors, meeting sessions (times and rooms, x-hours included), section dates, and the seat cap (null when unlimited; current enrollment is not available), 20 per page by default. Pass page.nextCursor as cursor to read the next page until page.hasMore is false. Use the returned CRN, subject, courseNumber, and section when calling manage_class.",
  inputSchema: {
    type: "object" as const,
    properties: {
      termId: {
        type: "string",
        minLength: 1,
        description: "Term.id to search within.",
      },
      q: {
        type: "string",
        minLength: 2,
        description: "Search text (minimum 2 characters) — matched against subject, number, and title.",
      },
      ...pageProps(PAGE_LIMITS),
    },
    required: ["termId", "q"],
    additionalProperties: false,
  },
  requiredScope: "mcp:read" as const,
};

type Input = PageArgs & { termId: string; q: string };

export async function runSearchTimetableCourses(_userId: string, input: Input) {
  if (input.q.length < 2) {
    throw new McpInvalidError("Query must be at least 2 characters");
  }

  const window = offsetWindow(input, PAGE_LIMITS);
  const fetched = await prisma.courseOffering.findMany({
    where: {
      termId: input.termId,
      searchText: { contains: input.q.toLowerCase() },
    },
    orderBy: [{ subject: "asc" }, { number: "asc" }, { section: "asc" }, { id: "asc" }],
    skip: window.skip,
    take: window.take,
    select: COURSE_HIT_SELECT,
  });

  const { rows: courses, page } = offsetPage(fetched, window);
  return { courses: courses.map(toCourseHit), page };
}
