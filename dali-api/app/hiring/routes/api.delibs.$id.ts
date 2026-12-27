import type { Route } from "./+types/api.delibs.$id";
import { z } from "zod";
import { prisma } from "~/lib/db.server";
import { requireAuth, requireCoreOrDomainLead, forbidden, hasLabMemberRecord } from "~/lib/auth";
import { parseJson } from "~/lib/validate";
import { findRound, parseTimeline } from "~/hiring/lib/cycle-timeline";
import { requireApiSignedOrForbidden } from "~/hiring/lib/confidentiality";
import { requireCycleAccess } from "~/hiring/lib/cycle-access.server";
import { closeDelibsSession } from "~/hiring/lib/delibs.server";
import { canReadDelibsSession } from "~/hiring/lib/delibs-access.server";
import type { DecisionType } from "~/generated/prisma/client";

const DelibsActionSchema = z.object({
  intent: z.enum(["close"]),
});

export async function loader({ request, params }: Route.LoaderArgs) {
  const auth = await requireAuth(request);
  if (!auth.ok) return auth.response;

  const session = await prisma.delibsSession.findUnique({
    where: { id: params.id },
  });

  if (!session) {
    return Response.json({ error: "Not found" }, { status: 404 });
  }

  if (!(await canReadDelibsSession(auth.user.sub, session)))
    return forbidden(request);

  const gate = await requireApiSignedOrForbidden(
    auth.user.sub,
    session.applicationCycleId,
  );
  if (gate) return gate;

  return Response.json(session);
}

export async function action({ request, params }: Route.ActionArgs) {
  const roleGate = await requireCoreOrDomainLead(request);
  if (!roleGate.ok) return roleGate.response;
  const auth = roleGate.auth;

  const sessionForGate = await prisma.delibsSession.findUnique({
    where: { id: params.id },
    select: { applicationCycleId: true, domainId: true },
  });
  if (!sessionForGate) {
    return Response.json({ error: "Not found" }, { status: 404 });
  }
  const denied = await requireCycleAccess(
    request,
    auth.user.sub,
    sessionForGate.applicationCycleId,
    sessionForGate.domainId,
  );
  if (denied) return denied;
  const gate = await requireApiSignedOrForbidden(
    auth.user.sub,
    sessionForGate.applicationCycleId,
  );
  if (gate) return gate;

  if (request.method === "POST") {
    const body = await parseJson(request, DelibsActionSchema);
    if (body instanceof Response) return body;
    const { intent } = body;

    if (intent === "close") {
      if (!(await hasLabMemberRecord(auth))) {
        return Response.json({ error: "Not a DALI member" }, { status: 403 });
      }

      const session = await prisma.delibsSession.findUnique({
        where: { id: params.id },
        include: { applicationCycle: { select: { timeline: true } } },
      });
      if (!session) {
        return Response.json({ error: "Not found" }, { status: 404 });
      }
      const round = findRound(parseTimeline(session.applicationCycle.timeline), session.roundId);
      if (!round) {
        return Response.json({ error: "This board's round is no longer in the timeline." }, { status: 409 });
      }

      const columnOrder = session.columnOrder as Record<string, string[]>;
      const decisions: Array<{
        domainApplicationId: string;
        type: DecisionType;
        waitlistRank: number | null;
        interviewRoundId?: string | null;
      }> = [];

      if (!round.isFinal) {
        // "Advance" writes no decision: the closed board itself is what
        // qualifies those applicants for the next round.
        for (const id of columnOrder["Interview"] ?? []) {
          decisions.push({
            domainApplicationId: id,
            type: "InvitedToInterview",
            waitlistRank: null,
            interviewRoundId: round.interviewRoundId,
          });
        }
        for (const id of columnOrder["Reject"] ?? []) {
          decisions.push({ domainApplicationId: id, type: "Rejected", waitlistRank: null });
        }
      } else {
        for (const id of columnOrder["Accept"] ?? []) {
          decisions.push({ domainApplicationId: id, type: "Accepted", waitlistRank: null });
        }
        for (const [rank, id] of (columnOrder["Waitlist"] ?? []).entries()) {
          decisions.push({ domainApplicationId: id, type: "Waitlisted", waitlistRank: rank + 1 });
        }
        for (const id of columnOrder["Reject"] ?? []) {
          decisions.push({ domainApplicationId: id, type: "Rejected", waitlistRank: null });
        }
      }

      await closeDelibsSession({
        sessionId: session.id,
        cycleId: session.applicationCycleId,
        domainId: session.domainId,
        roundId: session.roundId,
        actorId: auth.user.sub,
        decisions,
        request,
      });

      return Response.json({ closed: true, decisionsCreated: decisions.length });
    }
  }

  return Response.json({ error: "Invalid request" }, { status: 400 });
}
