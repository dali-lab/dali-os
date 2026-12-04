import { prisma } from "~/lib/db.server";
import { emit, memberActor, withEventsTx, type EventTx } from "~/lib/events/emit.server";
import { emitOfferingUpdated } from "./offering-events.server";

type Result = { ok: true } | { error: string; status: number };

const titleOf = (row: { draft: unknown; published: unknown }) => {
  const c = (row.published ?? row.draft) as { title?: string } | null;
  return c?.title?.trim() || "Untitled journey";
};

export interface OfferingJourney {
  id: string;
  title: string;
  isPublished: boolean;
  publicized: boolean;
  domainSlug: string;
  domainName: string;
  moduleCount: number;
}

/** The journey paired with an offering, for its manage page and hub. */
export async function getOfferingJourney(offeringId: string): Promise<OfferingJourney | null> {
  const row = await prisma.educationOffering.findUnique({
    where: { id: offeringId },
    select: {
      journey: {
        select: {
          id: true,
          draft: true,
          published: true,
          publicizedAt: true,
          domain: { select: { code: true, displayName: true } },
        },
      },
    },
  });
  const j = row?.journey;
  if (!j) return null;
  const modules = ((j.published ?? j.draft) as { modules?: unknown[] } | null)?.modules;
  return {
    id: j.id,
    title: titleOf(j),
    isPublished: j.published !== null,
    publicized: j.publicizedAt !== null,
    domainSlug: j.domain.code.toLowerCase(),
    domainName: j.domain.displayName,
    moduleCount: Array.isArray(modules) ? modules.length : 0,
  };
}

/** Journeys not paired to any offering, for the pairing picker. */
export async function listPairableJourneys(): Promise<{ id: string; title: string; domainName: string }[]> {
  const rows = await prisma.onboardingJourney.findMany({
    where: { offering: null },
    select: { id: true, draft: true, published: true, domain: { select: { displayName: true } } },
    orderBy: { createdAt: "desc" },
  });
  return rows.map((r) => ({ id: r.id, title: titleOf(r), domainName: r.domain.displayName }));
}

export async function pairJourney(
  offeringId: string,
  journeyId: string,
  actorId: string,
  request?: Request,
  tx?: EventTx,
): Promise<Result> {
  const journey = await prisma.onboardingJourney.findUnique({
    where: { id: journeyId },
    select: { id: true, offering: { select: { id: true } } },
  });
  if (!journey) return { error: "Journey not found.", status: 404 };
  if (journey.offering && journey.offering.id !== offeringId) {
    return { error: "That journey is already paired with another offering.", status: 409 };
  }
  await withEventsTx(tx, async (db) => {
    await db.educationOffering.update({ where: { id: offeringId }, data: { journeyId } });
    await emitOfferingUpdated(db, { offeringId, fields: ["journeyId"], actorId, request });
  });
  return { ok: true };
}

export async function unpairJourney(
  offeringId: string,
  actorId: string,
  request?: Request,
  tx?: EventTx,
): Promise<Result> {
  await withEventsTx(tx, async (db) => {
    await db.educationOffering.update({ where: { id: offeringId }, data: { journeyId: null } });
    await emitOfferingUpdated(db, { offeringId, fields: ["journeyId"], actorId, request });
  });
  return { ok: true };
}

/** Lists the paired journey under its domain in Journeys (or takes it back to offering-only). */
export async function setJourneyPublicized(
  offeringId: string,
  publicized: boolean,
  actorId: string,
  request?: Request,
  tx?: EventTx,
): Promise<Result> {
  const row = await prisma.educationOffering.findUnique({ where: { id: offeringId }, select: { journeyId: true } });
  if (!row?.journeyId) return { error: "This offering has no journey.", status: 400 };
  const journeyId = row.journeyId;
  await withEventsTx(tx, async (db) => {
    await db.onboardingJourney.update({
      where: { id: journeyId },
      data: { publicizedAt: publicized ? new Date() : null },
    });
    await emit(db, {
      type: "journey.publicized.changed",
      entityId: journeyId,
      actor: memberActor(actorId),
      data: { offeringId, publicized },
      request,
    });
  });
  return { ok: true };
}
