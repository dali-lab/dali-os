import { prisma } from "~/lib/db.server";
import { splitList } from "~/members/lib/list-input";
import {
  checkGithubUsername,
  checkLinkedinUrl,
  checkNetId,
  checkPersonalEmail,
  checkPersonalSite,
  checkPhoneNumber,
} from "~/members/lib/profile-validation";
import { addOrUpdateEligibility } from "~/admin/lib/eligibility.server";
import type { Level } from "~/admin/lib/eligibility";
import { assignHandleIfMissing } from "~/lib/handle.server";
import { SYSTEM, emit, memberActor, withEvents, withEventsTx, type EventTx } from "~/lib/events/emit.server";

// Idempotent: re-promoting an existing member is a no-op for membership. A
// brand-new member's DALIMember starts with a null onboardedAt so the layout
// gate sends them through /onboarding; an already-onboarded member keeps theirs.
export async function promoteToMember(
  args: {
    userId: string;
    domainId?: string;
    level?: Level;
    actorId: string | null;
    request?: Request;
  },
  tx?: EventTx,
): Promise<{ created: boolean }> {
  const existing = await prisma.dALIMember.findUnique({
    where: { userId: args.userId },
    select: { id: true },
  });
  await withEventsTx(tx, async (db) => {
    if (!existing) {
      await db.dALIMember.create({ data: { userId: args.userId } });
      await emit(db, {
        type: "member.created",
        entityId: args.userId,
        actor: args.actorId ? memberActor(args.actorId) : SYSTEM,
        data: { source: "promoted" },
        auditMetadata: { created: false },
        request: args.request,
      });
    }
    if (args.domainId && args.level) {
      await addOrUpdateEligibility(
        {
          userId: args.userId,
          domainId: args.domainId,
          level: args.level,
          actorId: args.actorId,
          request: args.request,
        },
        db,
      );
    }
  });
  return { created: !existing };
}

export const PROFILE_TEXT_FIELDS = [
  "pronouns",
  "major",
  "hometown",
  "linkedinUrl",
  "personalSite",
] as const;

export class MemberInputError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "MemberInputError";
  }
}

export type CreateMemberInput = {
  firstName?: string | null;
  lastName?: string | null;
  email?: string | null;
  daliEmail?: string | null;
  dartmouthEmail?: string | null;
  personalEmail?: string | null;
  netId?: string | null;
  githubUsername?: string | null;
  phoneNumber?: string | null;
  birthday?: string | null;
  dietaryRestrictions?: string | null;
  classYear?: number | string | null;
} & { [K in (typeof PROFILE_TEXT_FIELDS)[number]]?: string | null };

const IDENTITY_COLUMNS = ["daliEmail", "dartmouthEmail", "personalEmail", "netId"] as const;
type IdentityColumn = (typeof IDENTITY_COLUMNS)[number];
const EMAIL_COLUMNS = ["daliEmail", "dartmouthEmail", "personalEmail"] as const;
const IDENTITY_LABELS: Record<IdentityColumn, string> = {
  daliEmail: "DALI email",
  dartmouthEmail: "Dartmouth email",
  personalEmail: "personal email",
  netId: "NetID",
};
const FREE_TEXT_COLUMNS = ["githubUsername", "phoneNumber", "dietaryRestrictions"] as const;
const CHECKED_COLUMNS = {
  githubUsername: checkGithubUsername,
  phoneNumber: checkPhoneNumber,
  linkedinUrl: checkLinkedinUrl,
  personalSite: checkPersonalSite,
};

function parseBirthday(raw: string): Date {
  const date = /^\d{4}-\d{2}-\d{2}$/.test(raw) ? new Date(`${raw}T00:00:00.000Z`) : null;
  if (!date || Number.isNaN(date.getTime()) || date.toISOString().slice(0, 10) !== raw) {
    throw new MemberInputError("Birthday must be YYYY-MM-DD.");
  }
  return date;
}

async function isLoginEmailFree(address: string): Promise<boolean> {
  return !(await prisma.user.findFirst({ where: { email: address }, select: { id: true } }));
}

// Create a lab member, or promote the User that already owns any of the given
// identities. `email` is routed to its typed column by suffix so CAS/Google
// logins match later; explicit identity fields override that routing. An
// existing User only has blanks filled, never overwritten.
export async function createOrPromoteMember(
  input: CreateMemberInput,
  actorId: string,
  options: { allowMissingEmail?: boolean; request?: Request } = {},
): Promise<{ id: string; created: boolean }> {
  const firstName = input.firstName?.trim() ?? "";
  const lastName = input.lastName?.trim() ?? "";
  const lowered = (v?: string | null) => v?.trim().toLowerCase() ?? "";
  const email = lowered(input.email);
  if (!firstName || !lastName) {
    throw new MemberInputError("First and last name are required.");
  }

  const identity: Partial<Record<IdentityColumn, string>> = {};
  if (email) {
    identity[
      email.endsWith("@dali.dartmouth.edu")
        ? "daliEmail"
        : email.endsWith("@dartmouth.edu")
          ? "dartmouthEmail"
          : "personalEmail"
    ] = email;
  }
  for (const column of IDENTITY_COLUMNS) {
    const value = lowered(input[column]);
    if (value) identity[column] = value;
  }
  const hasEmail = EMAIL_COLUMNS.some((c) => identity[c]);
  if (!hasEmail && !(options.allowMissingEmail && identity.netId)) {
    throw new MemberInputError("An email is required.");
  }
  if (identity.daliEmail && !identity.daliEmail.endsWith("@dali.dartmouth.edu")) {
    throw new MemberInputError("The DALI email must be an @dali.dartmouth.edu address.");
  }
  if (identity.dartmouthEmail && !identity.dartmouthEmail.endsWith("@dartmouth.edu")) {
    throw new MemberInputError("The Dartmouth email must be an @dartmouth.edu address.");
  }
  for (const [column, check] of [
    ["personalEmail", checkPersonalEmail],
    ["netId", checkNetId],
  ] as const) {
    const result = check(identity[column] ?? "");
    if (!result.ok) throw new MemberInputError(result.error);
  }

  const birthdayRaw = input.birthday?.trim() ?? "";
  const birthday = birthdayRaw ? parseBirthday(birthdayRaw) : undefined;

  const profile: Record<string, string> = {};
  for (const field of [...PROFILE_TEXT_FIELDS, ...FREE_TEXT_COLUMNS]) {
    const raw = input[field]?.trim() ?? "";
    if (raw === "") continue;
    const check = CHECKED_COLUMNS[field as keyof typeof CHECKED_COLUMNS];
    const result = check ? check(raw) : { ok: true as const, value: raw };
    if (!result.ok) throw new MemberInputError(result.error);
    profile[field] = result.value;
  }
  const majors = profile.major ? splitList(profile.major) : null;
  const identityEntries = IDENTITY_COLUMNS.flatMap((c) =>
    identity[c] ? [[c, identity[c] as string] as const] : [],
  );
  const assertFree = async (column: IdentityColumn, value: string, selfId?: string) => {
    const taken = await prisma.user.findFirst({ where: { [column]: value }, select: { id: true } });
    if (taken && taken.id !== selfId) {
      throw new MemberInputError(`That ${IDENTITY_LABELS[column]} is already on another account.`);
    }
  };

  let classYear: number | undefined;
  const classYearRaw =
    typeof input.classYear === "string" ? input.classYear.trim() : input.classYear;
  if (classYearRaw !== undefined && classYearRaw !== null && classYearRaw !== "") {
    const n = Number(classYearRaw);
    if (!Number.isInteger(n) || n < 1900 || n > 2100) {
      throw new MemberInputError("Class year must be a 4-digit year.");
    }
    classYear = n;
  }

  const emailValues = EMAIL_COLUMNS.flatMap((c) => (identity[c] ? [identity[c] as string] : []));
  const loginEmail = emailValues[0];
  const existing = await prisma.user.findFirst({
    where: {
      OR: [
        ...emailValues.flatMap((value) =>
          [...EMAIL_COLUMNS, "email"].map((c) => ({ [c]: value })),
        ),
        ...(identity.netId ? [{ netId: identity.netId }] : []),
      ],
    },
    select: {
      id: true,
      email: true,
      daliEmail: true,
      dartmouthEmail: true,
      personalEmail: true,
      netId: true,
      classYear: true,
      githubUsername: true,
      phoneNumber: true,
      birthday: true,
      dietaryRestrictions: true,
      pronouns: true,
      major: true,
      hometown: true,
      linkedinUrl: true,
      personalSite: true,
      daliMember: { select: { id: true } },
    },
  });
  if (existing) {
    const held = new Set(EMAIL_COLUMNS.map((c) => existing[c]).filter(Boolean));
    const fill: Record<string, string | string[] | number | Date> = {};
    for (const [column, value] of identityEntries) {
      if (existing[column] != null) continue;
      if (column !== "netId" && held.has(value)) continue;
      await assertFree(column, value, existing.id);
      fill[column] = value;
    }
    for (const [field, value] of Object.entries(profile)) {
      if ((existing as Record<string, unknown>)[field] == null) fill[field] = value;
    }
    if (majors && existing.major == null) fill.majors = majors;
    if (classYear !== undefined && existing.classYear == null) fill.classYear = classYear;
    if (birthday && existing.birthday == null) fill.birthday = birthday;
    if (loginEmail && existing.email == null && (await isLoginEmailFree(loginEmail))) {
      fill.email = loginEmail;
    }
    await withEvents(async (db) => {
      await promoteToMember({ userId: existing.id, actorId, request: options.request }, db);
      if (Object.keys(fill).length > 0) {
        await db.user.update({ where: { id: existing.id }, data: fill });
      }
    });
    return { id: existing.id, created: false };
  }

  for (const [column, value] of identityEntries) await assertFree(column, value);
  const created = await withEvents(async (db) => {
    const user = await db.user.create({
      data: {
        firstName,
        lastName,
        ...(loginEmail ? { email: loginEmail } : {}),
        ...identity,
        ...profile,
        ...(majors ? { majors } : {}),
        classYear,
        birthday,
        daliMember: { create: {} },
      },
      select: { id: true },
    });
    await emit(db, {
      type: "member.created",
      entityId: user.id,
      actor: memberActor(actorId),
      data: { source: "created" },
      auditMetadata: { created: true },
      request: options.request,
    });
    return user;
  });
  await assignHandleIfMissing(created.id);
  return { id: created.id, created: true };
}
