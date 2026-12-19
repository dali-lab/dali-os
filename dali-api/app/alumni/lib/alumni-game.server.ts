import { prisma } from "~/lib/db.server";
import { emit, memberActor, withEventsTx, type EventTx } from "~/lib/events/emit.server";
import { chooseContactEmail } from "~/members/lib/contact-email.server";
import { BadRequestError } from "~/lib/http-error";
import { getUserRoles } from "~/lib/roles";
import { normalizeEmailAddress } from "~/lib/user-email.server";
import { COINS_PER_ANSWER, QUEST_COMPLETE_COINS } from "~/components/alumni-game/pixel-avatar";
import {
  profileFields,
  toQuestProfile,
  questRecord,
  questPercent,
  type QuestProfile,
  type QuestionContext,
} from "~/alumni/lib/quest";
import { isStudentAddress } from "~/alumni/lib/alumni-onboarding";
import { LEGACY_DOMAIN_ID } from "~/lib/prisma-shapes";
import { loadRolesRound } from "~/members/lib/legacy-roles.server";
import { titleCase } from "~/alumni/lib/alumni-onboarding";
import { onboardingOpenTo } from "~/members/lib/open-to";

export type QuestState = { profile: QuestProfile; ctx: QuestionContext; answered: string[]; member: boolean };

function isoDay(date: Date | null): string | null {
  return date ? date.toISOString().slice(0, 10) : null;
}

export async function loadQuestState(userId: string): Promise<QuestState> {
  const member = !(await getUserRoles(userId)).hasAlumniView;
  const [user, avatar, jobs, historyLines] = await Promise.all([
    prisma.user.findUniqueOrThrow({
      where: { id: userId },
      select: {
        firstName: true,
        lastName: true,
        email: true,
        daliEmail: true,
        personalEmail: true,
        classYear: true,
        currentLocation: true,
        currentLocationGeonameId: true,
        currentLocationCity: true,
        currentLocationRegion: true,
        hometown: true,
        birthday: true,
        majors: true,
        minors: true,
        askMeAbout: true,
        funFact: true,
        outsideOfWork: true,
        labGreeting: true,
        dietaryRestrictions: true,
        linkedinUrl: true,
        personalSite: true,
        pronouns: true,
        githubUsername: true,
        phoneNumber: true,
        alumniConfirmedFields: true,
        openToCoffeeChats: true,
        openToResumeReviews: true,
        openToPortfolioReviews: true,
        openToMentoring: true,
        openToSpeaking: true,
      },
    }),
    prisma.pixelAvatar.findUnique({
      where: { userId },
      select: { confirmedFields: true, skippedFields: true },
    }),
    prisma.workExperience.findMany({
      where: { userId },
      orderBy: [{ endDate: { sort: "desc", nulls: "first" } }, { startDate: { sort: "desc", nulls: "last" } }],
      select: { company: true, position: true, startDate: true, endDate: true },
    }),
    member ? Promise.resolve([]) : loadDaliHistoryLines(userId),
  ]);
  const confirmed = [...new Set([...user.alumniConfirmedFields, ...(avatar?.confirmedFields ?? [])])];
  const skipped = avatar?.skippedFields ?? [];
  const current = jobs.find((j) => j.endDate === null);
  const past = jobs.find((j) => j.endDate !== null);
  const line = (j: { company: string; position: string } | undefined, suffix = "") =>
    j ? `${j.position} at ${j.company}${suffix}` : null;
  const work = {
    current: line(current),
    past: line(past, past?.endDate ? `, until ${past.endDate.getUTCFullYear()}` : ""),
  };
  const questUser = { ...user, birthday: isoDay(user.birthday) };
  const profile = toQuestProfile({ user: questUser, confirmed, skipped, work, member });
  const emails = [user.personalEmail, user.daliEmail].filter(
    (e): e is string => typeof e === "string" && e !== "" && !isStudentAddress(e),
  );
  const currentEmail = typeof user.email === "string" ? normalizeEmailAddress(user.email) : null;
  const emailOptions = emails
    .map((address) => ({
      address,
      current: currentEmail !== null && normalizeEmailAddress(address) === currentEmail,
    }))
    .sort((a, b) => Number(b.current) - Number(a.current));
  const rolesRound = member ? null : await loadRolesRound(userId, { tokens: confirmed, skipped });
  const ctx: QuestionContext = {
    fullName: `${user.firstName} ${user.lastName}`.trim(),
    emails,
    emailOptions,
    historyLines,
    record: questRecord(questUser, work),
    placeOnRecord: user.currentLocationGeonameId != null,
    rolesRound,
    openTo: onboardingOpenTo(user),
    jobs: jobs.map((j) => ({
      company: j.company,
      startMonth: j.startDate ? j.startDate.toISOString().slice(0, 7) : "",
    })),
    ...(member ? { member: true } : {}),
  };
  return { profile, ctx, answered: confirmed, member };
}

export async function loadDaliHistoryLines(userId: string): Promise<string[]> {
  const [assignments, coreRows, leadRows, terms] = await Promise.all([
    prisma.projectAssignment.findMany({
      where: { userId, project: { kind: "Standard" } },
      select: {
        project: { select: { name: true } },
        domainId: true,
        domain: { select: { displayName: true } },
        term: { select: { code: true, sortKey: true } },
      },
    }),
    prisma.coreAssignment.findMany({
      where: { userId },
      select: { term: { select: { code: true, sortKey: true } } },
    }),
    prisma.domainLeadAssignment.findMany({
      where: { userId },
      select: {
        domain: { select: { displayName: true } },
        term: { select: { code: true, sortKey: true } },
      },
    }),
    prisma.term.findMany({ select: { sortKey: true } }),
  ]);
  const order = terms.map((t) => t.sortKey).sort((a, b) => a - b);
  const coreRuns: { first: { code: string; sortKey: number }; last: { code: string; sortKey: number } }[] = [];
  for (const c of [...coreRows].sort((a, b) => a.term.sortKey - b.term.sortKey)) {
    const run = coreRuns[coreRuns.length - 1];
    if (run && order.indexOf(c.term.sortKey) === order.indexOf(run.last.sortKey) + 1) run.last = c.term;
    else coreRuns.push({ first: c.term, last: c.term });
  }
  const rows = [
    ...assignments.map((a) => ({
      sortKey: a.term.sortKey,
      line:
        a.domainId === LEGACY_DOMAIN_ID
          ? `${a.term.code}: ${a.project.name}`
          : `${a.term.code}: ${a.project.name} (${titleCase(a.domain.displayName)})`,
    })),
    ...coreRuns.map((r) => ({
      sortKey: r.first.sortKey,
      line: r.first.code === r.last.code ? `${r.first.code}: Core` : `${r.first.code} to ${r.last.code}: Core`,
    })),
    ...leadRows.map((d) => ({
      sortKey: d.term.sortKey,
      line: `${d.term.code}: ${titleCase(d.domain.displayName)} Lead`,
    })),
  ];
  return rows.sort((a, b) => a.sortKey - b.sortKey).map((r) => r.line);
}

export async function loadQuestProfile(userId: string): Promise<QuestProfile> {
  return (await loadQuestState(userId)).profile;
}

export async function confirmQuestFields(userId: string, keys: readonly string[]) {
  const row = await prisma.user.findUnique({ where: { id: userId }, select: { alumniConfirmedFields: true } });
  if (!row) return;
  const missing = [...new Set(keys)].filter((k) => !row.alumniConfirmedFields.includes(k));
  if (missing.length === 0) return;
  await prisma.user.update({
    where: { id: userId },
    data: { alumniConfirmedFields: { push: missing } },
  });
}

export async function unconfirmQuestFields(userId: string, keys: readonly string[]) {
  const row = await prisma.user.findUnique({ where: { id: userId }, select: { alumniConfirmedFields: true } });
  if (!row) return;
  const kept = row.alumniConfirmedFields.filter((k) => !keys.includes(k));
  if (kept.length === row.alumniConfirmedFields.length) return;
  await prisma.user.update({ where: { id: userId }, data: { alumniConfirmedFields: { set: kept } } });
}

export async function confirmQuestField(userId: string, key: string) {
  await confirmQuestFields(userId, [key]);
}

export async function skipQuestField(userId: string, key: string): Promise<boolean> {
  const avatar = await prisma.pixelAvatar.findUnique({ where: { userId }, select: { userId: true } });
  if (!avatar) return false;
  await prisma.pixelAvatar.updateMany({
    where: { userId, NOT: { skippedFields: { has: key } } },
    data: { skippedFields: { push: key } },
  });
  return true;
}

export type PreferredEmailOutcome = "saved" | "code_sent";

export async function setPreferredEmail(userId: string, email: string, request?: Request): Promise<PreferredEmailOutcome> {
  const normalized = normalizeEmailAddress(email);
  if (isStudentAddress(normalized)) {
    throw new BadRequestError("A student @dartmouth.edu address can't be used. Pick another address.");
  }
  const { status } = await chooseContactEmail({ userId, address: normalized, request });
  return status === "code_sent" ? "code_sent" : "saved";
}


export async function markAlumniOnboarded(userId: string, at = new Date(), tx?: EventTx) {
  await withEventsTx(tx, async (db) => {
    const { count } = await db.user.updateMany({
      where: { id: userId, alumniOnboardedAt: null },
      data: { alumniOnboardedAt: at },
    });
    if (count === 0) return;
    await emit(db, { type: "alumni.onboarded", entityId: userId, actor: memberActor(userId), data: {} });
  });
}

export async function payQuestCoins(userId: string, profile: QuestProfile, answered: readonly string[]) {
  const avatar = await prisma.pixelAvatar.findUnique({
    where: { userId },
    select: { rewardedFields: true, skippedFields: true },
  });
  if (!avatar) return 0;
  const earned = profileFields(profile)
    .map((f) => f.key)
    .filter((key) => {
      const v = profile[key];
      return (
        typeof v === "string" &&
        v.trim() !== "" &&
        answered.includes(key) &&
        !avatar.skippedFields.includes(key) &&
        !avatar.rewardedFields.includes(key)
      );
    });
  if (earned.length === 0) return 0;
  const { count } = await prisma.pixelAvatar.updateMany({
    where: { userId, NOT: { rewardedFields: { hasSome: earned } } },
    data: { coins: { increment: earned.length * COINS_PER_ANSWER }, rewardedFields: { push: earned } },
  });
  return count === 0 ? 0 : earned.length * COINS_PER_ANSWER;
}

export async function questProgress(userId: string) {
  const { profile, ctx, answered, member } = await loadQuestState(userId);
  const percent = questPercent(profile);
  await payQuestCoins(userId, profile, answered);
  if (percent >= 100) {
    const now = new Date();
    await Promise.all([
      prisma.pixelAvatar.updateMany({
        where: { userId, questCompletedAt: null },
        data: { questCompletedAt: now, coins: { increment: QUEST_COMPLETE_COINS } },
      }),
      member ? null : markAlumniOnboarded(userId, now),
    ]);
  }
  return { profile, ctx, percent };
}
