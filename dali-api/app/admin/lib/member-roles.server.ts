import { prisma } from "~/lib/db.server";
import { coreCycleTermIds } from "~/lib/core-cycle.server";
import { emit, memberActor, withEventsTx, type EventTx } from "~/lib/events/emit.server";

type Ctx = { actorId: string; request?: Request };

const adminLabels = (m: { isStaff: boolean } | null) => (m ? (m.isStaff ? ["Admin", "Staff"] : ["Admin"]) : []);
export const coreTitleLabel = (leadTitle: string | null) => (leadTitle ? `Core: ${leadTitle}` : "Core");

function emitRoleChange(db: EventTx, ctx: Ctx, userId: string, before: string[], after: string[]) {
  return emit(db, {
    type: "member.role.changed",
    entityId: userId,
    actor: memberActor(ctx.actorId),
    data: { before, after },
    auditMetadata: { targetUserId: userId },
    request: ctx.request,
  });
}

export async function setAdminAccess(args: Ctx & { userId: string; value: boolean }, tx?: EventTx) {
  const { userId, value } = args;
  const before = await prisma.adminMembership.findUnique({ where: { userId }, select: { isStaff: true } });
  await withEventsTx(tx, async (db) => {
    if (value) {
      await db.adminMembership.upsert({
        where: { userId },
        update: {},
        create: { userId, grantedBy: args.actorId },
      });
    } else {
      await db.adminMembership.deleteMany({ where: { userId } });
    }
    if (value !== !!before) await emitRoleChange(db, args, userId, adminLabels(before), value ? ["Admin"] : []);
  });
}

// Staff implies Admin: marking Staff also grants Admin; un-marking keeps Admin.
export async function setStaffAccess(args: Ctx & { userId: string; value: boolean }, tx?: EventTx) {
  const { userId, value } = args;
  const before = await prisma.adminMembership.findUnique({ where: { userId }, select: { isStaff: true } });
  await withEventsTx(tx, async (db) => {
    if (value) {
      await db.adminMembership.upsert({
        where: { userId },
        update: { isStaff: true },
        create: { userId, grantedBy: args.actorId, isStaff: true },
      });
    } else {
      await db.adminMembership.updateMany({ where: { userId }, data: { isStaff: false } });
    }
    if (value !== !!before?.isStaff) {
      await emitRoleChange(
        db,
        args,
        userId,
        adminLabels(before),
        value ? ["Admin", "Staff"] : before ? ["Admin"] : [],
      );
    }
  });
}

export async function grantCoreTitle(
  args: Ctx & { userId: string; leadTitle: string | null; termIds: string[] },
  tx?: EventTx,
): Promise<{ created: number; coveredTermIds: string[] }> {
  const { userId, leadTitle } = args;
  const existing = await prisma.coreAssignment.findMany({
    where: { userId, termId: { in: args.termIds }, leadTitle },
    select: { termId: true },
  });
  const covered = new Set(existing.map((e) => e.termId));
  const missing = args.termIds.filter((t) => !covered.has(t));
  if (missing.length > 0) {
    await withEventsTx(tx, async (db) => {
      await db.coreAssignment.createMany({ data: missing.map((termId) => ({ userId, termId, leadTitle })) });
      await emitRoleChange(db, args, userId, [], [coreTitleLabel(leadTitle)]);
    });
  }
  return { created: missing.length, coveredTermIds: [...covered] };
}

export async function revokeCoreTitle(
  args: Ctx & { userId: string; leadTitle: string | null; termIds: string[] },
  tx?: EventTx,
) {
  await withEventsTx(tx, async (db) => {
    await db.coreAssignment.deleteMany({
      where: { userId: args.userId, leadTitle: args.leadTitle, termId: { in: args.termIds } },
    });
    await emitRoleChange(db, args, args.userId, [coreTitleLabel(args.leadTitle)], []);
  });
}

type LegacyRole = "Admin" | "HiringLead";

export async function setLegacyRoles(
  args: Ctx & { userId: string; roles: LegacyRole[]; termId: string },
  tx?: EventTx,
): Promise<{ hadHiringLead: boolean }> {
  const { userId, roles } = args;
  const [adminBefore, coreBefore, cycleTermIds] = await Promise.all([
    prisma.adminMembership.findUnique({ where: { userId }, select: { id: true } }),
    prisma.coreAssignment.findFirst({
      where: { userId, termId: args.termId, leadTitle: "Hiring Lead" },
      select: { id: true },
    }),
    coreCycleTermIds(args.termId),
  ]);
  const before: LegacyRole[] = [...(adminBefore ? (["Admin"] as const) : []), ...(coreBefore ? (["HiringLead"] as const) : [])];
  const wantAdmin = roles.includes("Admin");
  const wantHiringLead = roles.includes("HiringLead");

  await withEventsTx(tx, async (db) => {
    if (wantAdmin) {
      await db.adminMembership.upsert({ where: { userId }, update: {}, create: { userId, grantedBy: args.actorId } });
    } else {
      await db.adminMembership.deleteMany({ where: { userId } });
    }
    if (wantHiringLead) {
      const existing = await db.coreAssignment.findMany({
        where: { userId, termId: { in: cycleTermIds }, leadTitle: "Hiring Lead" },
        select: { termId: true },
      });
      const covered = new Set(existing.map((e) => e.termId));
      const missing = cycleTermIds.filter((tid) => !covered.has(tid));
      if (missing.length > 0) {
        await db.coreAssignment.createMany({
          data: missing.map((termId) => ({ userId, termId, leadTitle: "Hiring Lead" })),
        });
      }
    } else {
      await db.coreAssignment.deleteMany({
        where: { userId, termId: { in: cycleTermIds }, leadTitle: "Hiring Lead" },
      });
    }
    if (before.length !== roles.length || before.some((r) => !roles.includes(r))) {
      await emitRoleChange(db, args, userId, before, roles);
    }
  });
  return { hadHiringLead: !!coreBefore };
}
