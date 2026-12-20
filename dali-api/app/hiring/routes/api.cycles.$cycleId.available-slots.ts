import type { Route } from "./+types/api.cycles.$cycleId.available-slots";
import { prisma } from "~/lib/db.server";
import { requireAuth } from "~/lib/auth";
import { withCors, handlePreflight } from "~/lib/cors";
import { hasCycleAccess } from "~/lib/roles";
import { computeAvailableSlots } from "~/hiring/lib/scheduling";
import { invitedRoundId } from "~/hiring/lib/interview-rounds.server";
import { FIRST_INTERVIEW_ROUND_ID } from "~/hiring/lib/cycle-timeline";
import { INTERVIEW_MODE_HEADER, modeForRound, modeOfInterview, roundRoomCount, type InterviewMode } from "~/hiring/lib/applicant-interview.server";

const forbidden = () => Response.json({ error: "Forbidden" }, { status: 403 });

async function applicantRoundAndMode(
  userId: string,
  cycleId: string,
  domainIds: string[],
): Promise<{ roundId: string; mode: InterviewMode } | null> {
  const das = await prisma.domainApplication.findMany({
    where: {
      selected: true,
      domainId: { in: domainIds },
      application: { userId, applicationCycleId: cycleId },
    },
    select: {
      id: true,
      domainId: true,
      interviews: { where: { status: "Scheduled" }, select: { roomId: true, interviewRoundId: true } },
    },
  });
  if (domainIds.some((d) => !das.some((da) => da.domainId === d))) return null;

  const rounds = await Promise.all(das.map((da) => invitedRoundId(da.id)));
  const roundId = rounds[0];
  if (!roundId || rounds.some((r) => r !== roundId)) return null;

  const existing = das.flatMap((da) => da.interviews).find((i) => i.interviewRoundId === roundId);
  const mode = existing ? modeOfInterview(existing) : modeForRound(await roundRoomCount(cycleId, roundId));
  return { roundId, mode };
}

export async function loader({ request, params }: Route.LoaderArgs) {
  const preflight = handlePreflight(request);
  if (preflight) return preflight;

  const auth = await requireAuth(request);
  if (!auth.ok) return withCors(request, auth.response);

  const url = new URL(request.url);
  const domainIds = [...new Set(url.searchParams.getAll("domainId"))];
  if (domainIds.length === 0) {
    return withCors(request, Response.json({ error: "At least one domainId query param required" }, { status: 400 }));
  }

  let roundId = url.searchParams.get("round") ?? FIRST_INTERVIEW_ROUND_ID;
  let mode: InterviewMode = url.searchParams.get("mode") === "in-person" ? "in-person" : "online";
  if (!(await hasCycleAccess(auth.user.sub, params.cycleId!))) {
    const resolved = await applicantRoundAndMode(auth.user.sub, params.cycleId!, domainIds);
    if (!resolved) return withCors(request, forbidden());
    ({ roundId, mode } = resolved);
  }

  const slots = await computeAvailableSlots(params.cycleId!, roundId, domainIds, mode);
  const res = Response.json(slots);
  res.headers.set(INTERVIEW_MODE_HEADER, mode);
  return withCors(request, res);
}
