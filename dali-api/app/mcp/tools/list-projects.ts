import { prisma } from "~/lib/db.server";
import { listMyProjects } from "~/projects/lib/my-projects.server";
import { McpInvalidError } from "../errors";
import { offsetPage, offsetWindow, pageProps, type PageArgs } from "../pagination";
import { rosterEntry } from "./get-project-overview";
import { resolveTermCodes, type ResolvedTerm } from "./term-codes";

const PAGE_LIMITS = { defaultLimit: 50, maxLimit: 200 };
const MAX_ROSTER_TERMS = 4;

export const LIST_PROJECTS_TOOL = {
  name: "list_projects",
  description:
    "List projects. Default: every project in the lab (id, name, status, terms, partner orgs, and callerStaffed: whether the caller has been on it in any term), paged; filter by status or by the terms a project ran or had people staffed in, and add withRosters for who was on each project in those terms. With mine: only projects the caller is staffed on (any term), each with current-term role, current sprint and open task count, unpaged. Use get_project to drill into one.",
  inputSchema: {
    type: "object" as const,
    properties: {
      mine: {
        type: "boolean",
        description: "Only the caller's staffed projects, with current-term detail. Ignores status and paging.",
      },
      currentTermOnly: {
        type: "boolean",
        description: "mine only: limit to projects staffed for the current term. Default false.",
      },
      status: {
        description: "Restrict to these statuses. Default: all (Active, Paused, Archived). Ignored with mine.",
        type: "array",
        items: { enum: ["Active", "Paused", "Archived"], type: "string" },
        maxItems: 3,
      },
      terms: {
        description:
          "Only projects that ran or had someone staffed in any of these terms, by code (e.g. 22F), as returned by `list_terms`. An unknown code is an error. Ignored with mine.",
        type: "array",
        items: { type: "string", minLength: 1 },
        minItems: 1,
        maxItems: 60,
      },
      withRosters: {
        type: "boolean",
        description: `Needs terms (at most ${MAX_ROSTER_TERMS}): add rostersByTerm to each project, who was staffed in each of those terms, in term order. Ignored with mine.`,
      },
      ...pageProps(PAGE_LIMITS),
    },
    additionalProperties: false,
  },
  requiredScope: "mcp:read" as const,
};

type Input = PageArgs & {
  mine?: boolean;
  currentTermOnly?: boolean;
  status?: ("Active" | "Paused" | "Archived")[];
  terms?: string[];
  withRosters?: boolean;
};

export async function runListProjects(callerId: string, input: Input & { mine: true }): ReturnType<typeof listMyProjects>;
export async function runListProjects(callerId: string, input: Input & { mine?: false }): ReturnType<typeof listAllProjects>;
export async function runListProjects(
  callerId: string,
  input: Input,
): Promise<Awaited<ReturnType<typeof listMyProjects | typeof listAllProjects>>>;
export async function runListProjects(callerId: string, input: Input) {
  if (input.mine) return listMyProjects(callerId, { currentTermOnly: input.currentTermOnly });
  return listAllProjects(callerId, input);
}

async function listAllProjects(callerId: string, input: Input) {
  if (input.withRosters && !input.terms?.length) {
    throw new McpInvalidError("withRosters needs terms.");
  }
  if (input.withRosters && input.terms!.length > MAX_ROSTER_TERMS) {
    throw new McpInvalidError(`withRosters takes at most ${MAX_ROSTER_TERMS} terms.`);
  }
  const window = offsetWindow(input, PAGE_LIMITS);
  const terms: ResolvedTerm[] = input.terms?.length ? await resolveTermCodes(input.terms) : [];
  const termIds = terms.map((t) => t.id);
  const filters = {
    ...(input.status?.length ? { status: { in: input.status } } : {}),
    ...(termIds.length
      ? {
          OR: [
            { projectTerms: { some: { termId: { in: termIds } } } },
            { assignments: { some: { termId: { in: termIds } } } },
          ],
        }
      : {}),
  };
  const where = Object.keys(filters).length ? filters : undefined;
  const [fetched, total, assignments] = await Promise.all([
    prisma.project.findMany({
      where,
      orderBy: [{ status: "asc" }, { name: "asc" }, { id: "asc" }],
      skip: window.skip,
      take: window.take,
      select: {
        id: true,
        name: true,
        status: true,
        projectTerms: {
          select: { term: { select: { code: true, sortKey: true } } },
        },
        partners: {
          select: { partnerOrg: { select: { id: true, name: true } } },
        },
      },
    }),
    prisma.project.count({ where }),
    prisma.projectAssignment.findMany({
      where: { userId: callerId },
      select: { projectId: true },
    }),
  ]);
  const staffedIds = new Set(assignments.map((a) => a.projectId));
  const { rows: projects, page } = offsetPage(fetched, window, total);
  const rosters = input.withRosters
    ? await prisma.projectAssignment.findMany({
        where: { projectId: { in: projects.map((p) => p.id) }, termId: { in: termIds } },
        orderBy: [
          { level: "asc" },
          { user: { lastName: "asc" } },
          { user: { firstName: "asc" } },
          { userId: "asc" },
        ],
        select: {
          projectId: true,
          level: true,
          term: { select: { code: true } },
          user: { select: { id: true, firstName: true, lastName: true } },
          domain: { select: { displayName: true } },
        },
      })
    : null;

  return {
    page,
    projects: projects.map((p) => ({
      id: p.id,
      name: p.name,
      status: p.status,
      termCodes: p.projectTerms
        .map((pt) => pt.term)
        .sort((a, b) => a.sortKey - b.sortKey)
        .map((t) => t.code),
      partnerOrgs: p.partners.map((x) => x.partnerOrg),
      callerStaffed: staffedIds.has(p.id),
      ...(rosters
        ? {
            rostersByTerm: Object.fromEntries(
              terms.map((t) => [
                t.code,
                rosters
                  .filter((a) => a.projectId === p.id && a.term.code === t.code)
                  .map(rosterEntry),
              ]),
            ),
          }
        : {}),
    })),
  };
}
