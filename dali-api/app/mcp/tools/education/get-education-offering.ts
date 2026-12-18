import { getOfferingDetail } from "~/education/lib/offerings.server";
import { offeringPageData } from "~/education/lib/offering-page.server";
import { isOfferingManager } from "~/education/lib/access.server";
import { prisma } from "~/lib/db.server";
import type { McpCtx, McpTool } from "../../registry";
import { McpNotFoundError } from "../../registry";

export const GET_EDUCATION_OFFERING_TOOL = {
  name: "get_education_offering",
  description:
    "Get full detail for a single education offering: sessions, instructors, registration window, capacity, approved count. Enrolled students also see session notes and recordings.",
  inputSchema: {
    type: "object" as const,
    properties: {
      offeringId: { type: "string", minLength: 1 },
    },
    required: ["offeringId"],
    additionalProperties: false,
  },
  requiredScope: "mcp:read" as const,
};

type Input = { offeringId: string };
type Detail = NonNullable<Awaited<ReturnType<typeof getOfferingDetail>>>;

const iso = (d: Date | null) => d?.toISOString() ?? null;

function managerView(offering: Detail) {
  return {
    ...offering,
    registrationOpensAt: offering.registrationOpensAt.toISOString(),
    registrationClosesAt: offering.registrationClosesAt.toISOString(),
    startsAt: iso(offering.startsAt),
    endsAt: iso(offering.endsAt),
    closedOutAt: iso(offering.closedOutAt),
    sessions: offering.sessions.map((s) => ({
      ...s,
      datetime: s.datetime instanceof Date ? s.datetime.toISOString() : s.datetime,
    })),
  };
}

async function memberView(offering: Detail, myStatus: Awaited<ReturnType<typeof myApplicationStatus>>) {
  const page = await offeringPageData(offering, myStatus, false);
  const enrolled = myStatus === "Approved";
  return {
    id: offering.id,
    type: offering.type,
    title: offering.title,
    iconEmoji: offering.iconEmoji,
    coverSrc: offering.coverSrc,
    photos: offering.photos,
    status: offering.status,
    capacity: offering.capacity,
    requiresReview: offering.requiresReview,
    registrationOpensAt: offering.registrationOpensAt.toISOString(),
    registrationClosesAt: offering.registrationClosesAt.toISOString(),
    startsAt: iso(offering.startsAt),
    endsAt: iso(offering.endsAt),
    closedOutAt: iso(offering.closedOutAt),
    approvedCount: offering.approvedCount,
    instructors: offering.instructors,
    descriptionHtml: page.descriptionHtml,
    myStatus: page.myStatus,
    signUpsOpen: page.signUpsOpen,
    canApply: page.canApply,
    sessions: offering.sessions.map((s) => ({
      id: s.id,
      sequence: s.sequence,
      title: s.title,
      datetime: s.datetime.toISOString(),
      endsAt: iso(s.endsAt),
      location: s.location,
      ...(enrolled
        ? { notes: s.notes, recordingUrl: s.recordingUrl, journeyModuleIds: s.journeyModuleIds }
        : {}),
    })),
  };
}

async function myApplicationStatus(userId: string, offeringId: string) {
  const app = await prisma.educationApplication.findUnique({
    where: { applicantUserId_offeringId: { applicantUserId: userId, offeringId } },
    select: { status: true },
  });
  return app?.status ?? null;
}

export async function runGetEducationOffering(ctx: McpCtx, input: Input) {
  const offering = await getOfferingDetail(input.offeringId);
  if (!offering) throw new McpNotFoundError("Offering not found");

  if (await isOfferingManager(ctx.user.id, input.offeringId)) return managerView(offering);

  const myStatus = await myApplicationStatus(ctx.user.id, offering.id);
  if (offering.status === "Draft" && myStatus === null) throw new McpNotFoundError("Offering not found");

  return memberView(offering, myStatus);
}

export const GET_EDUCATION_OFFERING: McpTool = {
  def: GET_EDUCATION_OFFERING_TOOL,
  run: (ctx: McpCtx, args) =>
    runGetEducationOffering(ctx, args as Input),
};
