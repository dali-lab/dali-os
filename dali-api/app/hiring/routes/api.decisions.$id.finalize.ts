import type { Route } from "./+types/api.decisions.$id.finalize";
import { prisma } from "~/lib/db.server";
import { requireCoreOrDomainLead, requireLabMemberSession } from "~/lib/auth";
import { AlreadyFinalizedError, closedToDecisionsReason, DecisionReplacedError, finalizeDecision } from "~/hiring/lib/decisions.server";
import { requireCycleAccess } from "~/hiring/lib/cycle-access.server";
import { requireApiSignedOrForbidden } from "~/hiring/lib/confidentiality";

export async function action({ request, params }: Route.ActionArgs) {
  const roleGate = await requireCoreOrDomainLead(request);
  if (!roleGate.ok) return roleGate.response;

  if (request.method !== "POST") {
    return Response.json({ error: "Method not allowed" }, { status: 405 });
  }

  const memberGate = await requireLabMemberSession(request);
  if (!memberGate.ok) return memberGate.response;
  const auth = memberGate.auth;

  const decision = await prisma.decision.findUnique({
    where: { id: params.id },
    include: {
      domainApplication: {
        select: {
          domainId: true,
          closureReason: true,
          application: {
            select: {
              applicationCycleId: true,
              statusUpdates: { select: { newStatus: true, createdAt: true } },
            },
          },
        },
      },
    },
  });
  if (!decision) {
    return Response.json({ error: "Decision not found" }, { status: 404 });
  }
  const denied = await requireCycleAccess(
    request,
    auth.user.sub,
    decision.domainApplication.application.applicationCycleId,
    decision.domainApplication.domainId,
  );
  if (denied) return denied;
  if (decision.stage !== "Draft") {
    return Response.json({ error: "Only Draft decisions can be finalized" }, { status: 409 });
  }
  const closed = closedToDecisionsReason(decision.domainApplication);
  if (closed) return Response.json({ error: closed }, { status: 409 });

  const gate = await requireApiSignedOrForbidden(
    auth.user.sub,
    decision.domainApplication.application.applicationCycleId,
  );
  if (gate) return gate;

  let finalized;
  try {
    finalized = await finalizeDecision({
      decision,
      cycleId: decision.domainApplication.application.applicationCycleId,
      actorId: auth.user.sub,
      request,
    });
  } catch (err) {
    if (err instanceof AlreadyFinalizedError) {
      return Response.json(
        { error: "This decision has already been finalized.", alreadyFinalized: true },
        { status: 409 },
      );
    }
    if (err instanceof DecisionReplacedError) {
      return Response.json({ error: err.message }, { status: 409 });
    }
    throw err;
  }

  return Response.json(finalized, { status: 201 });
}
