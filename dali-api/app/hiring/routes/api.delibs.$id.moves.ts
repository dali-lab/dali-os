import type { Route } from "./+types/api.delibs.$id.moves";
import { z } from "zod";
import { prisma } from "~/lib/db.server";
import { requireCoreOrDomainLead } from "~/lib/auth";
import { requireCycleAccess } from "~/hiring/lib/cycle-access.server";
import { logAuditEvent } from "~/lib/audit";
import { publishDelibsChange } from "~/hiring/lib/delibs-events.server";
import { findRound, parseTimeline } from "~/hiring/lib/cycle-timeline";
import { applyMove } from "~/hiring/lib/delibs";
import { idSchema, parseJson } from "~/lib/validate";
import { requireApiSignedOrForbidden } from "~/hiring/lib/confidentiality";

const MoveSchema = z.object({
  cardId: idSchema,
  toColumn: idSchema,
  order: z.array(idSchema).max(10_000).optional(),
});

export async function action({ request, params }: Route.ActionArgs) {
  const gate = await requireCoreOrDomainLead(request);
  if (!gate.ok) return gate.response;
  const auth = gate.auth;

  if (request.method !== "POST") {
    return Response.json({ error: "Method not allowed" }, { status: 405 });
  }


  const sessionForAuth = await prisma.delibsSession.findUnique({
    where: { id: params.id },
    select: { applicationCycleId: true, domainId: true },
  });
  if (!sessionForAuth) {
    return Response.json({ error: "Not found" }, { status: 404 });
  }
  const denied = await requireCycleAccess(
    request,
    auth.user.sub,
    sessionForAuth.applicationCycleId,
    sessionForAuth.domainId,
  );
  if (denied) return denied;

  const confidentialityGate = await requireApiSignedOrForbidden(
    auth.user.sub,
    sessionForAuth.applicationCycleId,
  );
  if (confidentialityGate) return confidentialityGate;

  const body = await parseJson(request, MoveSchema);
  if (body instanceof Response) return body;
  const { cardId, toColumn, order } = body;

  if (!cardId || typeof cardId !== "string") {
    return Response.json({ error: "cardId is required" }, { status: 400 });
  }
  if (!toColumn || typeof toColumn !== "string") {
    return Response.json({ error: "toColumn is required" }, { status: 400 });
  }

  try {
    const updated = await prisma.$transaction(
      async (tx) => {
        await tx.$queryRaw`SELECT "id" FROM "DelibsSession" WHERE "id" = ${params.id} FOR UPDATE`;
        const session = await tx.delibsSession.findUnique({
          where: { id: params.id },
          include: { applicationCycle: { select: { timeline: true } } },
        });
        if (!session) {
          throw new Error("__NOT_FOUND__");
        }
        if (session.status === "Closed") {
          throw new Error("__CLOSED__");
        }

        const validColumns: readonly string[] =
          findRound(parseTimeline(session.applicationCycle.timeline), session.roundId)?.columns ?? [];
        if (!validColumns.includes(toColumn)) {
          throw new Error("__INVALID_COLUMN__");
        }

        const current = (session.columnOrder ?? {}) as Record<string, string[]>;
        const next = applyMove(current, validColumns, cardId, toColumn, order);

        const result = await tx.delibsSession.update({
          where: { id: params.id },
          data: { columnOrder: next },
        });
        return result;
      },
    );

    await logAuditEvent({
      action: "delibs.move",
      userId: auth.user.sub,
      targetId: params.id!,
      metadata: {
        cycleId: sessionForAuth.applicationCycleId,
        cardId,
        toColumn,
      },
      request,
    });

    publishDelibsChange(sessionForAuth.applicationCycleId);
    return Response.json(updated);
  } catch (err: any) {
    if (err?.message === "__NOT_FOUND__") {
      return Response.json({ error: "Not found" }, { status: 404 });
    }
    if (err?.message === "__CLOSED__") {
      return Response.json({ error: "Session is closed" }, { status: 409 });
    }
    if (err?.message === "__INVALID_COLUMN__") {
      return Response.json({ error: "Invalid column" }, { status: 400 });
    }
    throw err;
  }
}

