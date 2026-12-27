import { prisma } from "~/lib/db.server";
import { domainApplicationState } from "~/hiring/lib/application-pipeline-filter";
import { domainApplicationBlindLabels } from "~/hiring/lib/anonymization.server";
import { confidentialityCleared, getCycleConfidentialityState } from "~/hiring/lib/confidentiality";
import { hasCycleAccess } from "~/lib/roles";
import { seesAllCycleDomains } from "~/hiring/lib/cycle-access.server";
import { McpForbiddenError, McpNotFoundError } from "../../registry";
import { pageArray, pageProps, type PageArgs } from "../../pagination";

const PAGE_LIMITS = { defaultLimit: 50, maxLimit: 200 };

export const LIST_APPLICATIONS_TOOL = {
  name: "list_applications",
  description:
    "List domain application summary rows for a hiring cycle. Optionally filter by domain or application status. Core/domain-leads see all domains; reviewers see only their assigned domains, once they have signed the cycle's confidentiality agreement. Returns applicant summary rows (no full answers). Pass page.nextCursor as cursor to read the next page until page.hasMore is false.",
  inputSchema: {
    type: "object" as const,
    properties: {
      cycleId: {
        type: "string",
        minLength: 1,
        description: "ApplicationCycle.id to list applications for.",
      },
      domainId: {
        type: "string",
        description: "Optional domain filter. Only return applications for this domain.",
      },
      status: {
        type: "string",
        description:
          "Optional application status filter (e.g. Submitted, Draft, Withdrawn).",
      },
      ...pageProps(PAGE_LIMITS),
    },
    required: ["cycleId"],
    additionalProperties: false,
  },
  requiredScope: "mcp:read" as const,
};

type Input = PageArgs & { cycleId: string; domainId?: string; status?: string };

export async function runListApplications(userId: string, input: Input): Promise<unknown> {
  const cycle = await prisma.applicationCycle.findUnique({
    where: { id: input.cycleId },
    select: { id: true },
  });
  if (!cycle) throw new McpNotFoundError("Cycle not found");

  if (!(await hasCycleAccess(userId, input.cycleId))) {
    throw new McpForbiddenError("No access to this cycle");
  }

  const confState = await getCycleConfidentialityState(userId, input.cycleId);
  if (!confidentialityCleared(confState)) {
    throw new McpForbiddenError(
      `Confidentiality agreement required (${confState.status}). Sign it in the web app first.`,
    );
  }

  let visibleDomainIds: string[] | null = null; // null = all

  if (!(await seesAllCycleDomains(userId, input.cycleId))) {
    const reviewerRows = await prisma.cycleReviewer.findMany({
      where: { userId, applicationCycleId: input.cycleId },
      select: { domainId: true },
    });
    visibleDomainIds = reviewerRows.map((r) => r.domainId);
    if (visibleDomainIds.length === 0) return emptyResult(input);
  }

  const effectiveDomainIds: string[] | undefined =
    input.domainId
      ? visibleDomainIds
        ? visibleDomainIds.includes(input.domainId)
          ? [input.domainId]
          : []
        : [input.domainId]
      : visibleDomainIds ?? undefined;

  if (effectiveDomainIds !== undefined && effectiveDomainIds.length === 0) return emptyResult(input);

  const whereOr = effectiveDomainIds
    ? [{ domainId: { in: effectiveDomainIds } }]
    : undefined;

  const domainApps = await prisma.domainApplication.findMany({
    where: {
      application: { applicationCycleId: input.cycleId },
      selected: true,
      ...(whereOr ? { OR: whereOr } : {}),
    },
    select: {
      id: true,
      domainId: true,
      submittedAt: true,
      closureReason: true,
      domain: { select: { displayName: true, name: true } },
      application: {
        select: {
          id: true,
          user: { select: { firstName: true, lastName: true } },
          statusUpdates: {
            orderBy: { createdAt: "desc" },
            select: { newStatus: true, createdAt: true },
          },
        },
      },
      _count: { select: { reviews: true } },
    },
  });

  // Status is event-sourced, so the filter can't be pushed into Prisma.
  const statusOf = (da: (typeof domainApps)[number]) =>
    domainApplicationState({ ...da, statusUpdates: da.application.statusUpdates });
  const filtered = input.status ? domainApps.filter((da) => statusOf(da) === input.status) : domainApps;

  const blindLabels = await domainApplicationBlindLabels({
    cycleId: input.cycleId,
    domainApplicationIds: filtered.map((da) => da.id),
  });

  // Sorted after blinding (as the web list is) so row order can't leak the
  // alphabetical position of a blinded applicant's real name.
  const sorted = filtered
      .map((da) => {
        const u = da.application.user;
        const status = statusOf(da);
        const submittedAt = status === "Draft" ? null : da.submittedAt;
        return {
          domainApplicationId: da.id,
          applicationId: da.application.id,
          applicantName:
            blindLabels.get(da.id) ??
            (`${u.firstName ?? ""} ${u.lastName ?? ""}`.trim() || null),
          domain: da.domain?.displayName ?? da.domain?.name ?? null,
          domainId: da.domainId ?? null,
          status,
          submittedAt: submittedAt ? submittedAt.toISOString() : null,
          reviewCount: da._count.reviews,
        };
      })
      .sort(
        (a, b) =>
          (a.applicantName ?? "").localeCompare(b.applicantName ?? "", undefined, { numeric: true }) ||
          (a.domain ?? "").localeCompare(b.domain ?? "") ||
          a.domainApplicationId.localeCompare(b.domainApplicationId),
      );
  const { rows, page } = pageArray(sorted, input, PAGE_LIMITS);
  return { applications: rows, page };
}

function emptyResult(input: Input) {
  const { rows, page } = pageArray([], input, PAGE_LIMITS);
  return { applications: rows, page };
}
