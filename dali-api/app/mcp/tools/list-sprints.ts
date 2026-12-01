// MCP `list_sprints` — a project's sprints. Any authenticated member can read.
//
// Sprints are not stored rows: a sprint is a fixed one-week band anchored to
// each term the project runs (Sprint 1..N per term), the same grid the project
// timeline and task board draw. A task belongs to a sprint by its dates. This
// tool computes that grid so callers can see the sprint calendar.

import { prisma } from "~/lib/db.server";
import { DAY, termLabWeeks } from "~/projects/lib/timeline-days";
import { easternToday } from "~/lib/lab-weeks.shared";


export const LIST_SPRINTS_TOOL = {
  name: "list_sprints",
  description:
    "List a project's sprints. Sprints are fixed one-week bands anchored to each term the project runs (Sprint 1..N per term); a task belongs to a sprint by its dates rather than an assignment. Read-only.",
  inputSchema: {
    type: "object" as const,
    properties: {
      projectId: { type: "string", minLength: 1 },
    },
    required: ["projectId"],
    additionalProperties: false,
  },
  requiredScope: "mcp:read" as const,
};

type Input = { projectId: string };

export async function runListSprints(_callerId: string, input: Input) {
  const project = await prisma.project.findUnique({
    where: { id: input.projectId },
    select: {
      projectTerms: {
        select: {
          term: { select: { code: true, startDate: true, endDate: true, sortKey: true } },
        },
      },
    },
  });
  const terms = (project?.projectTerms ?? [])
    .map((pt) => pt.term)
    .sort((a, b) => a.sortKey - b.sortKey);

  const today = easternToday(new Date());
  const sprints: {
    term: string;
    number: number;
    label: string;
    startsAt: string;
    endsAt: string;
    phase: "past" | "current" | "upcoming";
  }[] = [];
  for (const t of terms) {
    for (const week of termLabWeeks({ startsAt: t.startDate.toISOString(), endsAt: t.endDate.toISOString() })) {
      const phase =
        today >= week.startMs && today <= week.endMs ? "current" : today > week.endMs ? "past" : "upcoming";
      sprints.push({
        term: t.code,
        number: week.week,
        label: `Sprint ${week.week}`,
        startsAt: new Date(week.startMs).toISOString(),
        endsAt: new Date(week.endMs + DAY).toISOString(),
        phase,
      });
    }
  }

  return { sprints };
}
