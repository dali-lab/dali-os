import { prisma } from "~/lib/db.server";
import { getApiBaseUrl } from "~/lib/app-env";
import { htmlToPlainText } from "~/lib/email";
import { emailTemplateDef, isEmailTemplateKey, type EmailTemplateKey } from "~/email/lib/registry";
import { renderEmailTemplate } from "~/email/lib/templates.server";
import { queueFreshInvite, sendLaunchInvite } from "./alumni-invite.server";
import { deriveRosterStage, stageCanBeInvited, stageNeedsNewLink, type RosterStage } from "./roster-stage";

export const DEFAULT_TEMPLATE_KEY: EmailTemplateKey = "alumni.invite";
export const INVITE_CHUNK_SIZE = 100;
export const BATCH_NAME_MAX = 80;

export type LaunchCandidate = {
  id: string;
  firstName: string;
  email: string | null;
  daliEmail: string | null;
  personalEmail: string | null;
};

export type LaunchTarget = { userId: string; firstName: string; address: string };

const DARTMOUTH_DOMAINS = ["@dartmouth.edu", "@dali.dartmouth.edu"];

export function inviteAddress(u: Pick<LaunchCandidate, "email" | "daliEmail" | "personalEmail">): string | null {
  const address = [u.personalEmail, u.daliEmail, u.email].map((a) => a?.trim().toLowerCase()).find(Boolean);
  return address ?? null;
}

export function isDartmouthAddress(address: string | null | undefined): boolean {
  const a = address?.trim().toLowerCase();
  return !!a && DARTMOUTH_DOMAINS.some((d) => a.endsWith(d));
}

export function alumContactAddress(
  u: Pick<LaunchCandidate, "email" | "daliEmail" | "personalEmail"> & {
    alumniOnboardedAt: Date | null;
    hasUsedInvite: boolean;
  },
): string | null {
  if (u.alumniOnboardedAt || u.hasUsedInvite) return u.email?.trim().toLowerCase() || inviteAddress(u);
  return inviteAddress(u);
}

export type LaunchPlan = {
  targets: LaunchTarget[];
  noAddress: string[];
  withoutPersonal: string[];
  dartmouthOnly: string[];
  alreadyInvited: number;
};

export function planLaunch(
  candidates: LaunchCandidate[],
  invitedInBatch: ReadonlySet<string>,
  opts: { only: string[] | null; limit: number | null; includeDartmouthOnly?: boolean },
): LaunchPlan {
  const only = opts.only ? new Set(opts.only) : null;
  const includeDartmouthOnly = opts.includeDartmouthOnly ?? true;
  const targets: LaunchTarget[] = [];
  const noAddress: string[] = [];
  const withoutPersonal: string[] = [];
  const dartmouthOnly: string[] = [];
  let alreadyInvited = 0;

  for (const u of candidates) {
    if (only && !only.has(u.id)) continue;
    if (invitedInBatch.has(u.id)) {
      alreadyInvited += 1;
      continue;
    }
    const address = inviteAddress(u);
    if (!address) {
      noAddress.push(u.id);
      continue;
    }
    if (!u.personalEmail?.trim()) withoutPersonal.push(u.id);
    if (isDartmouthAddress(address)) {
      dartmouthOnly.push(u.id);
      if (!includeDartmouthOnly) continue;
    }
    targets.push({ userId: u.id, firstName: u.firstName, address });
  }

  return {
    targets: opts.limit === null ? targets : targets.slice(0, opts.limit),
    noAddress,
    withoutPersonal,
    dartmouthOnly,
    alreadyInvited,
  };
}

export type AlumInviteRow = { createdAt: Date; usedAt: Date | null; expiresAt: Date; batch: string | null; sentTo: string };

export type AlumRecord = LaunchCandidate & {
  lastName: string;
  classYear: number | null;
  currentLocationCity?: string | null;
  alumniOnboardedAt: Date | null;
  lastActiveAt: Date | null;
  invites: AlumInviteRow[];
  stage: RosterStage;
};

export async function loadAlumni(opts: { userIds?: readonly string[]; now?: Date } = {}): Promise<AlumRecord[]> {
  const now = opts.now ?? new Date();
  const users = await prisma.user.findMany({
    where: { membershipStatus: "Alumni", ...(opts.userIds ? { id: { in: [...opts.userIds] } } : {}) },
    select: {
      id: true,
      firstName: true,
      lastName: true,
      email: true,
      daliEmail: true,
      personalEmail: true,
      classYear: true,
      currentLocationCity: true,
      alumniOnboardedAt: true,
      lastActiveAt: true,
      alumniInvites: {
        select: { createdAt: true, usedAt: true, expiresAt: true, batch: true, sentTo: true },
        orderBy: { createdAt: "asc" },
      },
    },
    orderBy: [{ lastName: "asc" }, { firstName: "asc" }, { id: "asc" }],
  });
  return users.map((u) => {
    const { alumniInvites, ...rest } = u;
    return {
      ...rest,
      invites: alumniInvites,
      stage: deriveRosterStage({
        alumniOnboardedAt: u.alumniOnboardedAt,
        lastActiveAt: u.lastActiveAt,
        invites: alumniInvites,
        now,
      }),
    };
  });
}

export function normalizeBatchName(raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  const name = raw.trim();
  return name && name.length <= BATCH_NAME_MAX ? name : null;
}

export function resolveInviteTemplate(raw: unknown): EmailTemplateKey | null {
  const key = raw ?? DEFAULT_TEMPLATE_KEY;
  if (typeof key !== "string" || !isEmailTemplateKey(key)) return null;
  return (emailTemplateDef(key).variables as readonly string[]).includes("inviteLink") ? key : null;
}

async function invitedUserIdsInBatch(batch: string, userIds: readonly string[]): Promise<Set<string>> {
  const rows = await prisma.alumniInvite.findMany({
    where: { batch, userId: { in: [...userIds] } },
    select: { userId: true },
  });
  return new Set(rows.map((r) => r.userId));
}

async function launchCandidates(userIds: readonly string[]): Promise<LaunchCandidate[]> {
  const alumni = await loadAlumni({ userIds });
  return alumni.filter((a) => stageCanBeInvited(a.stage));
}

export type InvitePreview = {
  eligible: number;
  personal: number;
  dartmouthOnly: number;
  noAddress: number;
  alreadyInvited: number;
  toSend: number;
  skippedNotInvitable: number;
  subject: string | null;
  bodyText: string | null;
};

export async function previewInviteBatch(args: {
  userIds: readonly string[];
  batch: string;
  includeDartmouthOnly: boolean;
  templateKey?: EmailTemplateKey;
}): Promise<InvitePreview> {
  const templateKey = args.templateKey ?? DEFAULT_TEMPLATE_KEY;
  const [candidates, invited, rendered] = await Promise.all([
    launchCandidates(args.userIds),
    invitedUserIdsInBatch(args.batch, args.userIds),
    renderEmailTemplate(templateKey, {
      firstName: "Ada",
      inviteLink: `${getApiBaseUrl()}/alumni/invite/example`,
    }),
  ]);
  const all = planLaunch(candidates, invited, { only: null, limit: null });
  const plan = planLaunch(candidates, invited, {
    only: null,
    limit: null,
    includeDartmouthOnly: args.includeDartmouthOnly,
  });
  const dartmouthOnly = all.dartmouthOnly.length;
  return {
    eligible: candidates.length,
    personal: all.targets.length - dartmouthOnly,
    dartmouthOnly,
    noAddress: all.noAddress.length,
    alreadyInvited: all.alreadyInvited,
    toSend: plan.targets.length,
    skippedNotInvitable: args.userIds.length - candidates.length,
    subject: rendered?.subject ?? null,
    bodyText: rendered ? htmlToPlainText(rendered.html) : null,
  };
}

export type InviteChunkResult = {
  queued: number;
  noAddress: number;
  dartmouthOnlySkipped: number;
  alreadyInvited: number;
  notInvitable: number;
};

export async function sendInviteChunk(args: {
  userIds: readonly string[];
  batch: string;
  includeDartmouthOnly: boolean;
  templateKey?: EmailTemplateKey;
}): Promise<InviteChunkResult> {
  if (args.userIds.length > INVITE_CHUNK_SIZE) {
    throw new Error(`Send at most ${INVITE_CHUNK_SIZE} invites per request.`);
  }
  const templateKey = args.templateKey ?? DEFAULT_TEMPLATE_KEY;
  const [candidates, invited] = await Promise.all([
    launchCandidates(args.userIds),
    invitedUserIdsInBatch(args.batch, args.userIds),
  ]);
  const plan = planLaunch(candidates, invited, {
    only: null,
    limit: null,
    includeDartmouthOnly: args.includeDartmouthOnly,
  });
  let queued = 0;
  for (const target of plan.targets) {
    const { queued: ok } = await sendLaunchInvite({ ...target, batch: args.batch, templateKey });
    if (ok) queued += 1;
  }
  return {
    queued,
    noAddress: plan.noAddress.length,
    dartmouthOnlySkipped: args.includeDartmouthOnly ? 0 : plan.dartmouthOnly.length,
    alreadyInvited: plan.alreadyInvited,
    notInvitable: args.userIds.length - candidates.length,
  };
}

export type NewLinkResult = { ok: true } | { ok: false; reason: "not-eligible" | "cooldown" };

async function queueNewLinkFor(alum: AlumRecord | undefined): Promise<NewLinkResult> {
  const last = alum?.invites[alum.invites.length - 1];
  if (!alum || !last || !stageNeedsNewLink(alum.stage)) return { ok: false, reason: "not-eligible" };
  const queued = await queueFreshInvite({ userId: alum.id, sentTo: last.sentTo, batch: last.batch });
  return queued ? { ok: true } : { ok: false, reason: "cooldown" };
}

export async function sendNewLink(userId: string): Promise<NewLinkResult> {
  const [alum] = await loadAlumni({ userIds: [userId] });
  return queueNewLinkFor(alum);
}

export async function sendNewLinks(
  userIds: readonly string[],
): Promise<{ queued: number; cooldown: number; notEligible: number }> {
  const byId = new Map((await loadAlumni({ userIds })).map((a) => [a.id, a]));
  const tally = { queued: 0, cooldown: 0, notEligible: 0 };
  for (const id of userIds) {
    const res = await queueNewLinkFor(byId.get(id));
    if (res.ok) tally.queued += 1;
    else if (res.reason === "cooldown") tally.cooldown += 1;
    else tally.notEligible += 1;
  }
  return tally;
}

export async function setAlumniBatch(userIds: readonly string[], batch: string): Promise<number> {
  const alumni = await loadAlumni({ userIds });
  const latestIds = await prisma.alumniInvite.findMany({
    where: { userId: { in: alumni.map((a) => a.id) } },
    orderBy: { createdAt: "desc" },
    distinct: ["userId"],
    select: { id: true },
  });
  if (latestIds.length === 0) return 0;
  const { count } = await prisma.alumniInvite.updateMany({
    where: { id: { in: latestIds.map((i) => i.id) } },
    data: { batch },
  });
  return count;
}
