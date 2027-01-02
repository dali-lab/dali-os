import { resolvePhotoUrl } from "~/lib/photo";
import { prisma } from "~/lib/db.server";
import { emit, memberActor, SYSTEM, withEvents, type EventTx } from "~/lib/events/emit.server";
import type { MaintenancePlan } from "~/generated/prisma/enums";
import { personName } from "~/lib/core-members.server";
import { effectivePi } from "./planning-gap";
import {
  classifyDecision,
  continueStatusWrites,
  normalizeRoles,
  type NextStepFields,
  nextTerm,
  type RenewalCardModel,
  type RenewalRole,
} from "./partner-renewals";

type TermRef = { id: string; code: string; sortKey: number };

export async function loadRenewalCards(
  pickedTerm: TermRef,
  allTerms: TermRef[],
): Promise<{ decisionTerm: TermRef | null; cards: RenewalCardModel[] }> {
  const decisionTerm = nextTerm(allTerms, pickedTerm.sortKey);
  const projects = await prisma.project.findMany({
    where: {
      OR: [
        { projectTerms: { some: { termId: pickedTerm.id } } },
        { maintenancePlans: { some: { endedAt: null } } },
      ],
    },
    select: {
      id: true,
      name: true,
      iconEmoji: true,
      maintenancePlans: {
        where: { endedAt: null },
        orderBy: { startedAt: "desc" },
        take: 1,
        select: { plan: true, feeCents: true, startTerm: { select: { code: true } } },
      },
      projectTerms: {
        select: {
          termId: true,
          pi: { select: { id: true, firstName: true, lastName: true, daliEmail: true, photoUrl: true } },
        },
      },
      partners: {
        orderBy: { startedAt: "asc" },
        select: { endedAt: true, partnerOrg: { select: { id: true, name: true } } },
      },
    },
  });
  if (!decisionTerm || projects.length === 0) return { decisionTerm, cards: [] };

  const projectIds = projects.map((p) => p.id);
  const laterTermIds = allTerms.filter((t) => t.sortKey >= pickedTerm.sortKey).map((t) => t.id);
  const termById = new Map(allTerms.map((t) => [t.id, t]));
  const orgIds = [...new Set(projects.flatMap((p) => p.partners.map((l) => l.partnerOrg.id)))];

  const [statuses, requests, contacts] = await Promise.all([
    prisma.projectTermStatus.findMany({
      where: { projectId: { in: projectIds }, termId: { in: laterTermIds } },
      select: {
        projectId: true,
        termId: true,
        isContinuing: true,
        feeCents: true,
        reason: true,
        nextStep: true,
        nextStepDueAt: true,
      },
    }),
    prisma.projectRoleRequest.findMany({
      where: { projectId: { in: projectIds }, termId: { in: laterTermIds } },
      select: { projectId: true, termId: true, slots: true, domain: { select: { id: true, displayName: true } } },
    }),
    orgIds.length
      ? prisma.partnerActivity.groupBy({
          by: ["orgId"],
          where: { orgId: { in: orgIds } },
          _max: { createdAt: true },
        })
      : Promise.resolve([] as { orgId: string | null; _max: { createdAt: Date | null } }[]),
  ]);
  const lastByOrg = new Map(contacts.map((c) => [c.orgId, c._max.createdAt]));

  const rolesFor = (projectId: string, termId: string): RenewalRole[] => {
    const merged = new Map<string, RenewalRole>();
    for (const r of requests) {
      if (r.projectId !== projectId || r.termId !== termId) continue;
      const cur = merged.get(r.domain.id);
      if (cur) cur.slots += r.slots;
      else merged.set(r.domain.id, { domainId: r.domain.id, name: r.domain.displayName, slots: r.slots });
    }
    return [...merged.values()];
  };

  const cards = await Promise.all(projects.map(async (p): Promise<RenewalCardModel> => {
    const mine = statuses.filter((s) => s.projectId === p.id);
    const rows = mine
      .map((s) => ({ s, t: termById.get(s.termId) }))
      .filter((x): x is { s: (typeof mine)[number]; t: TermRef } => !!x.t)
      .filter((x) => x.t.sortKey >= decisionTerm.sortKey)
      .map((x) => ({ sortKey: x.t.sortKey, code: x.t.code, isContinuing: x.s.isContinuing }));
    const plan = p.maintenancePlans[0] ?? null;
    const verdict = plan
      ? { column: "maintaining" as const, fromTermCode: null, effectiveCode: null }
      : classifyDecision(rows, decisionTerm.sortKey);
    const effectiveTerm = verdict.effectiveCode
      ? allTerms.find((t) => t.code === verdict.effectiveCode)
      : null;
    const decisionRow = mine.find((s) => s.termId === decisionTerm.id);
    const detail = verdict.column === "continuing" && effectiveTerm
      ? mine.find((s) => s.termId === effectiveTerm.id)
      : decisionRow;
    const orgs = p.partners.filter((l) => !l.endedAt);
    const linked = orgs.length ? orgs : p.partners;
    const lastContact = linked
      .map((l) => lastByOrg.get(l.partnerOrg.id) ?? null)
      .filter((d): d is Date => !!d)
      .sort((a, b) => b.getTime() - a.getTime())[0];
    const pi = effectivePi(
      p.projectTerms.map((pt) => ({ sortKey: termById.get(pt.termId)?.sortKey ?? Infinity, pi: pt.pi })),
      pickedTerm.sortKey,
    );
    return {
      projectId: p.id,
      name: p.name,
      iconEmoji: p.iconEmoji,
      orgName: linked[0]?.partnerOrg.name ?? null,
      termCount: p.projectTerms.length,
      piUserId: pi?.id ?? null,
      piName: pi ? personName(pi) : null,
      piPhotoUrl: await resolvePhotoUrl(pi?.photoUrl),
      column: verdict.column,
      fromTermCode: verdict.fromTermCode,
      nextStep: detail?.nextStep ?? null,
      nextStepDueAt: detail?.nextStepDueAt?.toISOString() ?? null,
      lastContactAt: lastContact?.toISOString() ?? null,
      reason: verdict.column === "not_continuing" ? (decisionRow?.reason ?? null) : null,
      feeCents: detail?.feeCents ?? null,
      lastRoles: rolesFor(p.id, pickedTerm.id),
      decidedRoles: effectiveTerm ? rolesFor(p.id, effectiveTerm.id) : [],
      maintenance: plan
        ? { plan: plan.plan, feeCents: plan.feeCents, startTermCode: plan.startTerm?.code ?? null }
        : null,
    };
  }));
  return { decisionTerm, cards };
}

type Db = typeof prisma;

export async function setTermPi(input: {
  projectId: string;
  termId: string;
  piUserId: string | null;
  actorId: string;
  request?: Request;
}): Promise<boolean> {
  return withEvents(async (tx) => {
    const row = await tx.projectTerm.findUnique({
      where: { projectId_termId: { projectId: input.projectId, termId: input.termId } },
      select: { piUserId: true },
    });
    if (!row) return false;
    if (row.piUserId === input.piUserId) return true;
    await tx.projectTerm.update({
      where: { projectId_termId: { projectId: input.projectId, termId: input.termId } },
      data: { piUserId: input.piUserId },
    });
    await emit(tx, {
      type: "project.pi.changed",
      entityId: input.projectId,
      actor: memberActor(input.actorId),
      data: { termId: input.termId, from: row.piUserId, to: input.piUserId },
      request: input.request,
    });
    return true;
  });
}

export async function applyContinue(
  _db: Db,
  input: {
    projectId: string;
    decisionTermId: string;
    chosenTermId: string;
    feeCents: number | null;
    roles: { domainId: string; slots: number }[];
    userId: string;
    request?: Request;
  } & Partial<NextStepFields>,
): Promise<void> {
  const roles = normalizeRoles(input.roles);
  const writes = continueStatusWrites(input.decisionTermId, input.chosenTermId);
  await withEvents(async (tx) => {
    await endMaintenance(tx, input.projectId, input.userId);
    const staleReturn = await skipReturnTerm(tx, input.projectId, input.decisionTermId);
    if (staleReturn && staleReturn !== input.chosenTermId) {
      await releaseTerm(tx, input.projectId, staleReturn);
    }
    for (const w of writes) {
      const isChosen = w.isContinuing;
      const data = {
        isContinuing: w.isContinuing,
        setBy: input.userId,
        setAt: new Date(),
        ...(isChosen
          ? {
              feeCents: input.feeCents,
              reason: null,
              nextStep: input.nextStep ?? null,
              nextStepDueAt: input.nextStepDueAt ?? null,
            }
          : {}),
      };
      await tx.projectTermStatus.upsert({
        where: { projectId_termId: { projectId: input.projectId, termId: w.termId } },
        create: { projectId: input.projectId, termId: w.termId, ...data },
        update: data,
      });
    }
    await tx.projectTerm.upsert({
      where: { projectId_termId: { projectId: input.projectId, termId: input.chosenTermId } },
      create: { projectId: input.projectId, termId: input.chosenTermId },
      update: {},
    });
    await tx.projectRoleRequest.deleteMany({
      where: { projectId: input.projectId, termId: input.chosenTermId },
    });
    if (roles.length) {
      await tx.projectRoleRequest.createMany({
        data: roles.map((r) => ({
          projectId: input.projectId,
          termId: input.chosenTermId,
          domainId: r.domainId,
          level: "P1" as const,
          slots: r.slots,
        })),
      });
    }
    await emit(tx, {
      type: "project.renewal.decided",
      entityId: input.projectId,
      actor: memberActor(input.userId),
      data: { decision: "continue", decisionTermId: input.decisionTermId, chosenTermId: input.chosenTermId },
      auditMetadata: { renewalIntent: "continue" },
      request: input.request,
    });
  });
}

export async function applyNotContinuing(
  _db: Db,
  input: { projectId: string; decisionTermId: string; reason: string; userId: string; request?: Request } & Partial<NextStepFields>,
): Promise<void> {
  const data = {
    isContinuing: false,
    reason: input.reason,
    feeCents: null,
    nextStep: input.nextStep ?? null,
    nextStepDueAt: input.nextStepDueAt ?? null,
    setBy: input.userId,
    setAt: new Date(),
  };
  await withEvents(async (tx) => {
    await endMaintenance(tx, input.projectId, input.userId);
    await releaseFormerDecision(tx, input.projectId, input.decisionTermId);
    await tx.projectTermStatus.upsert({
      where: { projectId_termId: { projectId: input.projectId, termId: input.decisionTermId } },
      create: { projectId: input.projectId, termId: input.decisionTermId, ...data },
      update: data,
    });
    await emit(tx, {
      type: "project.renewal.decided",
      entityId: input.projectId,
      actor: memberActor(input.userId),
      data: { decision: "not_continuing", decisionTermId: input.decisionTermId },
      auditMetadata: { renewalIntent: "not-continuing" },
      request: input.request,
    });
  });
}

export async function applyUndecided(
  _db: Db,
  input: { projectId: string; decisionTermId: string; userId?: string; request?: Request } & Partial<NextStepFields>,
): Promise<void> {
  const keepRow = !!input.nextStep;
  const undecidedData = {
    isContinuing: null,
    feeCents: null,
    reason: null,
    nextStep: input.nextStep ?? null,
    nextStepDueAt: input.nextStepDueAt ?? null,
    setBy: input.userId ?? null,
    setAt: new Date(),
  };
  await withEvents(async (tx) => {
    await endMaintenance(tx, input.projectId, input.userId ?? null);
    const decided = () =>
      emit(tx, {
        type: "project.renewal.decided",
        entityId: input.projectId,
        actor: input.userId ? memberActor(input.userId) : SYSTEM,
        data: { decision: "undecided", decisionTermId: input.decisionTermId },
        auditMetadata: { renewalIntent: "undecided" },
        request: input.request,
      });
    const decision = await tx.projectTermStatus.findUnique({
      where: { projectId_termId: { projectId: input.projectId, termId: input.decisionTermId } },
      select: { isContinuing: true, term: { select: { sortKey: true } } },
    });
    if (!decision) {
      if (keepRow) {
        await tx.projectTermStatus.create({
          data: { projectId: input.projectId, termId: input.decisionTermId, ...undecidedData },
        });
        await decided();
      }
      return;
    }
    const toClear = [input.decisionTermId];
    if (!decision.isContinuing) {
      const later = await tx.projectTermStatus.findMany({
        where: {
          projectId: input.projectId,
          isContinuing: true,
          term: { sortKey: { gt: decision.term.sortKey } },
        },
        orderBy: { term: { sortKey: "asc" } },
        take: 1,
        select: { termId: true },
      });
      toClear.push(...later.map((l) => l.termId));
    }
    for (const termId of toClear) {
      const status = await tx.projectTermStatus.findUnique({
        where: { projectId_termId: { projectId: input.projectId, termId } },
        select: { isContinuing: true },
      });
      if (keepRow && termId === input.decisionTermId) {
        await tx.projectTermStatus.update({
          where: { projectId_termId: { projectId: input.projectId, termId } },
          data: undecidedData,
        });
      } else {
        await tx.projectTermStatus.deleteMany({ where: { projectId: input.projectId, termId } });
      }
      if (status?.isContinuing) await releaseStaffing(tx, input.projectId, termId);
    }
    await decided();
  });
}

type Tx = EventTx;

// Puts the project on (or switches its tier of) the maintenance plan. The
// decision term is marked not continuing, so it drops out of term planning.
export async function applyMaintain(
  _db: Db,
  input: {
    projectId: string;
    decisionTermId: string;
    plan: MaintenancePlan;
    feeCents: number | null;
    userId: string;
    request?: Request;
  } & Partial<NextStepFields>,
): Promise<void> {
  const data = {
    isContinuing: false,
    reason: null,
    feeCents: null,
    nextStep: input.nextStep ?? null,
    nextStepDueAt: input.nextStepDueAt ?? null,
    setBy: input.userId,
    setAt: new Date(),
  };
  await withEvents(async (tx) => {
    await releaseFormerDecision(tx, input.projectId, input.decisionTermId);
    await tx.projectTermStatus.upsert({
      where: { projectId_termId: { projectId: input.projectId, termId: input.decisionTermId } },
      create: { projectId: input.projectId, termId: input.decisionTermId, ...data },
      update: data,
    });
    const open = await tx.projectMaintenance.findFirst({
      where: { projectId: input.projectId, endedAt: null },
      select: { id: true },
    });
    if (open) {
      await tx.projectMaintenance.update({
        where: { id: open.id },
        data: { plan: input.plan, feeCents: input.feeCents },
      });
    } else {
      await tx.projectMaintenance.create({
        data: {
          projectId: input.projectId,
          plan: input.plan,
          feeCents: input.feeCents,
          startTermId: input.decisionTermId,
          startedById: input.userId,
        },
      });
    }
    await emit(tx, {
      type: "project.maintenance.changed",
      entityId: input.projectId,
      actor: memberActor(input.userId),
      data: { change: open ? "plan_changed" : "started", plan: input.plan },
      request: input.request,
    });
    await emit(tx, {
      type: "project.renewal.decided",
      entityId: input.projectId,
      actor: memberActor(input.userId),
      data: { decision: "maintain", decisionTermId: input.decisionTermId },
      auditMetadata: { renewalIntent: "maintain" },
      request: input.request,
    });
  });
}

export async function setMaintenancePlan(
  db: Db,
  input: { projectId: string; plan: MaintenancePlan; actorId: string; request?: Request },
): Promise<"ok" | "not-on-plan"> {
  const open = await db.projectMaintenance.findFirst({
    where: { projectId: input.projectId, endedAt: null },
    select: { id: true },
  });
  if (!open) return "not-on-plan";
  const settings = await db.partnerCrmSettings.findUnique({
    where: { id: "default" },
    select: { maintenanceHostingCents: true, maintenanceMildCents: true, maintenanceMediumCents: true },
  });
  const price = {
    Hosting: settings?.maintenanceHostingCents,
    Mild: settings?.maintenanceMildCents,
    Medium: settings?.maintenanceMediumCents,
  }[input.plan];
  await withEvents(async (tx) => {
    await tx.projectMaintenance.update({
      where: { id: open.id },
      data: { plan: input.plan, ...(price != null ? { feeCents: price } : {}) },
    });
    await emit(tx, {
      type: "project.maintenance.changed",
      entityId: input.projectId,
      actor: memberActor(input.actorId),
      data: { change: "plan_changed", plan: input.plan },
      request: input.request,
    });
  });
  return "ok";
}

async function endMaintenance(tx: Tx, projectId: string, userId: string | null): Promise<void> {
  const { count } = await tx.projectMaintenance.updateMany({
    where: { projectId, endedAt: null },
    data: { endedAt: new Date(), endedById: userId },
  });
  if (count > 0) {
    await emit(tx, {
      type: "project.maintenance.changed",
      entityId: projectId,
      actor: userId ? memberActor(userId) : SYSTEM,
      data: { change: "ended" },
    });
  }
}

// Before a decision that stops term work: undo the term a skip pointed at,
// or the decision term itself when it had been marked continuing.
async function releaseFormerDecision(tx: Tx, projectId: string, decisionTermId: string): Promise<void> {
  const staleReturn = await skipReturnTerm(tx, projectId, decisionTermId);
  if (staleReturn) {
    await releaseTerm(tx, projectId, staleReturn);
    return;
  }
  const decision = await tx.projectTermStatus.findUnique({
    where: { projectId_termId: { projectId, termId: decisionTermId } },
    select: { isContinuing: true },
  });
  if (decision?.isContinuing) await releaseStaffing(tx, projectId, decisionTermId);
}

// The later term an earlier "continue from a later term" decision pointed at:
// set only when the decision term is marked not continuing.
async function skipReturnTerm(tx: Tx, projectId: string, decisionTermId: string): Promise<string | null> {
  const decision = await tx.projectTermStatus.findUnique({
    where: { projectId_termId: { projectId, termId: decisionTermId } },
    select: { isContinuing: true, term: { select: { sortKey: true } } },
  });
  if (decision?.isContinuing !== false) return null;
  const later = await tx.projectTermStatus.findFirst({
    where: { projectId, isContinuing: true, term: { sortKey: { gt: decision.term.sortKey } } },
    orderBy: { term: { sortKey: "asc" } },
    select: { termId: true },
  });
  return later?.termId ?? null;
}

async function releaseTerm(tx: Tx, projectId: string, termId: string): Promise<void> {
  await tx.projectTermStatus.deleteMany({ where: { projectId, termId } });
  await releaseStaffing(tx, projectId, termId);
}

// Undoes a renewal-planned term unless people are already staffed on it; the
// term itself stays when Core gave it a PI.
async function releaseStaffing(tx: Tx, projectId: string, termId: string): Promise<void> {
  const assigned = await tx.projectAssignment.count({ where: { projectId, termId } });
  if (assigned > 0) return;
  await tx.projectRoleRequest.deleteMany({ where: { projectId, termId } });
  await tx.projectTerm.deleteMany({ where: { projectId, termId, piUserId: null } });
}
