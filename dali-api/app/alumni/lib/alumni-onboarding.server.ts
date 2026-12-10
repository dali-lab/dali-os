import {
  createWorkExperience,
  deleteWorkExperience,
  updateWorkExperience,
} from "~/members/lib/work-experience-writes.server";
import { prisma } from "~/lib/db.server";
import { BadRequestError } from "~/lib/http-error";
import { LAB_MEMBER_WHERE } from "~/lib/prisma-shapes";
import { resolvePhotoUrl } from "~/lib/photo";
import { confirmQuestFields, loadQuestState, markAlumniOnboarded, unconfirmQuestFields } from "~/alumni/lib/alumni-game.server";
import { QUEST_FIELDS, filledCount } from "~/alumni/lib/quest";
import { impersonationAllowsWrites, isImpersonating, requireAuth } from "~/lib/auth";
import { isFeatureEnabled } from "~/lib/feature-flags.server";
import { isSafeLoginNext } from "~/lib/login-next";
import { getUserRoles } from "~/lib/roles";
import { updateProfileFields } from "~/members/lib/profile-update.server";
import {
  LINKEDIN_SHAPE_HINT,
  classTag,
  joinRoles,
  normalizeLinkedinUrl,
  pluralize,
  summarizeDali,
  FORM_STEPS,
  isOnboardingStep,
  type FormStep,
  type OnboardingStep,
} from "~/alumni/lib/alumni-onboarding";
import { onboardingOpenTo, openToPatch, type OpenToChoices } from "~/members/lib/open-to";
import { loadRolesView, type RolesView } from "~/members/lib/legacy-roles.server";

export async function advanceOnboardingStep(userId: string, step: FormStep) {
  const earlier = FORM_STEPS.slice(0, FORM_STEPS.indexOf(step));
  await prisma.user.updateMany({
    where: {
      id: userId,
      OR: [{ alumniOnboardingStep: null }, { alumniOnboardingStep: { in: ["lab", ...earlier] } }],
    },
    data: { alumniOnboardingStep: step },
  });
}

export async function choosePath(userId: string, path: "form" | "lab") {
  if (path === "form") return advanceOnboardingStep(userId, "email");
  await markLabStepIfUnset(userId);
}

export async function backToStart(userId: string) {
  await prisma.user.updateMany({ where: { id: userId }, data: { alumniOnboardingStep: null } });
}

export async function markLabStepIfUnset(userId: string) {
  await prisma.user.updateMany({
    where: { id: userId, alumniOnboardingStep: null, alumniOnboardedAt: null },
    data: { alumniOnboardingStep: "lab" },
  });
}

export async function loadLabProgress(userId: string) {
  const { profile } = await loadQuestState(userId);
  return { labAnswered: filledCount(profile), labTotal: QUEST_FIELDS.length };
}

export function savedOnboardingStep(raw: string | null | undefined): OnboardingStep | null {
  return isOnboardingStep(raw) ? raw : null;
}

export async function loadOnboardingProgress(userId: string) {
  const [row, lab] = await Promise.all([
    prisma.user.findUnique({ where: { id: userId }, select: { alumniOnboardingStep: true } }),
    loadLabProgress(userId),
  ]);
  return { step: savedOnboardingStep(row?.alumniOnboardingStep), ...lab };
}

export async function alumniLandingFor(userId: string, requestedPath: string, request: Request): Promise<string> {
  const path = isSafeLoginNext(requestedPath) ? requestedPath : "/";
  if (path.startsWith("/alumni/onboarding")) return path;
  const roles = await getUserRoles(userId, request);
  if (!roles.hasAlumniView) return path;
  if (!(await isFeatureEnabled("alumni-onboarding-v5", userId, roles, request))) return path;
  const auth = await requireAuth(request);
  if (auth.ok && isImpersonating(auth) && !impersonationAllowsWrites()) return path;
  const row = await prisma.user.findUnique({
    where: { id: userId },
    select: { alumniOnboardedAt: true },
  });
  if (!row || row.alumniOnboardedAt !== null) return path;
  return `/alumni/onboarding?next=${encodeURIComponent(path)}`;
}

export type WorkJob = {
  id: string;
  position: string;
  company: string;
  location: string | null;
  startYear: number | null;
  endYear: number | null;
  current: boolean;
  startMonth: string;
  endMonth: string | null;
};

export type OnboardingData = {
  userId: string;
  firstName: string;
  fullName: string;
  classYear: number | null;
  majors: string[];
  minors: string[];
  hometown: string | null;
  basedIn: {
    currentLocation: string | null;
    currentLocationGeonameId: number | null;
    currentLocationLat: number | null;
    currentLocationCity: string | null;
    currentLocationRegion: string | null;
    currentLocationCountry: string | null;
  };
  linkedinUrl: string;
  personalSite: string;
  birthday: string;
  dietaryRestrictions: string;
  dietaryConfirmed: boolean;
  dali: { projectCount: number; termCount: number; projectNames: string[]; rolesLine: string };
  roles: RolesView;
  jobs: WorkJob[];
  funFact: string;
  outsideOfWork: string;
  askMeAbout: string[];
  openTo: OpenToChoices;
  photoUrl: string | null;
  nameTag: { name: string; subtitle: string | null };
  worthALook: { connect: { title: string; detail: string }; peers: { detail: string; to: string } };
};

function toJob(row: {
  id: string;
  company: string;
  position: string;
  location: string | null;
  startDate: Date | null;
  endDate: Date | null;
}): WorkJob {
  return {
    id: row.id,
    position: row.position,
    company: row.company,
    location: row.location,
    startYear: row.startDate ? row.startDate.getUTCFullYear() : null,
    endYear: row.endDate ? row.endDate.getUTCFullYear() : null,
    current: row.endDate === null,
    startMonth: row.startDate ? row.startDate.toISOString().slice(0, 7) : "",
    endMonth: row.endDate ? row.endDate.toISOString().slice(0, 7) : null,
  };
}

function firstProjectOf(
  rows: readonly { project: { id: string; name: string }; term: { sortKey: number } }[],
): { id: string; name: string } | undefined {
  return [...rows].sort((a, b) => a.term.sortKey - b.term.sortKey)[0]?.project;
}

async function worthALookFor(
  userId: string,
  city: string | null,
  firstProject: { id: string; name: string } | undefined,
): Promise<OnboardingData["worthALook"]> {
  const [nearby, peers] = await Promise.all([
    city
      ? prisma.user.count({ where: { ...LAB_MEMBER_WHERE, id: { not: userId }, currentLocationCity: city } })
      : Promise.resolve(0),
    firstProject
      ? prisma.user.count({
          where: {
            ...LAB_MEMBER_WHERE,
            id: { not: userId },
            projectAssignments: { some: { projectId: firstProject.id } },
          },
        })
      : Promise.resolve(0),
  ]);
  return {
    connect: {
      title: city ? `Alumni in ${city}` : "Alumni on the Map",
      detail: !city ? "See where DALI alumni live now" : nearby > 0 ? `${nearby} nearby on Map` : "See who is around on Map",
    },
    peers: {
      detail:
        peers > 0 && firstProject
          ? `${pluralize(peers, "person", "people")} who also worked on ${firstProject.name}`
          : "Find people who worked on the same projects",
      to: firstProject ? `/community?project=${encodeURIComponent(firstProject.id)}` : "/community",
    },
  };
}

export async function loadWorthALook(userId: string): Promise<OnboardingData["worthALook"]> {
  const user = await prisma.user.findUniqueOrThrow({
    where: { id: userId },
    select: {
      currentLocationCity: true,
      projectAssignments: { select: { project: { select: { id: true, name: true } }, term: { select: { id: true, sortKey: true } }, domain: { select: { id: true, displayName: true } } } },
    },
  });
  return worthALookFor(userId, user.currentLocationCity, firstProjectOf(user.projectAssignments));
}

export async function loadOnboarding(userId: string): Promise<OnboardingData> {
  const user = await prisma.user.findUniqueOrThrow({
    where: { id: userId },
    select: {
      firstName: true,
      lastName: true,
      classYear: true,
      majors: true,
      minors: true,
      hometown: true,
      currentLocation: true,
      currentLocationGeonameId: true,
      currentLocationLat: true,
      currentLocationCity: true,
      currentLocationRegion: true,
      currentLocationCountry: true,
      linkedinUrl: true,
      personalSite: true,
      birthday: true,
      dietaryRestrictions: true,
      photoUrl: true,
      funFact: true,
      outsideOfWork: true,
      askMeAbout: true,
      openToCoffeeChats: true,
      openToResumeReviews: true,
      openToPortfolioReviews: true,
      openToMentoring: true,
      openToSpeaking: true,
      alumniConfirmedFields: true,
      workExperiences: {
        orderBy: [{ endDate: { sort: "desc", nulls: "first" } }, { startDate: { sort: "desc", nulls: "last" } }],
        select: { id: true, company: true, position: true, location: true, startDate: true, endDate: true },
      },
      projectAssignments: {
        select: {
          project: { select: { id: true, name: true } },
          term: { select: { id: true, sortKey: true } },
          domain: { select: { id: true, displayName: true } },
        },
      },
    },
  });

  const dali = summarizeDali(user.projectAssignments);
  const city = user.currentLocationCity;

  const [photoUrl, roles, worthALook] = await Promise.all([
    resolvePhotoUrl(user.photoUrl),
    loadRolesView(userId),
    worthALookFor(userId, city, firstProjectOf(user.projectAssignments)),
  ]);

  const fullName = `${user.firstName} ${user.lastName}`.trim();
  const jobs = user.workExperiences.map(toJob);
  const nowJob = jobs.find((j) => j.current) ?? null;

  return {
    userId,
    firstName: user.firstName,
    fullName,
    classYear: user.classYear,
    majors: user.majors,
    minors: user.minors,
    hometown: user.hometown,
    basedIn: {
      currentLocation: user.currentLocation,
      currentLocationGeonameId: user.currentLocationGeonameId,
      currentLocationLat: user.currentLocationLat,
      currentLocationCity: user.currentLocationCity,
      currentLocationRegion: user.currentLocationRegion,
      currentLocationCountry: user.currentLocationCountry,
    },
    linkedinUrl: user.linkedinUrl ?? "",
    personalSite: user.personalSite ?? "",
    birthday: user.birthday ? user.birthday.toISOString().slice(0, 10) : "",
    dietaryRestrictions: user.dietaryRestrictions ?? "",
    dietaryConfirmed: user.alumniConfirmedFields.includes("dietaryRestrictions"),
    dali: {
      projectCount: dali.projectCount,
      termCount: dali.termCount,
      projectNames: dali.projectNames,
      rolesLine: joinRoles(dali.roles),
    },
    roles,
    jobs,
    funFact: user.funFact ?? "",
    outsideOfWork: user.outsideOfWork ?? "",
    askMeAbout: user.askMeAbout,
    openTo: onboardingOpenTo(user),
    photoUrl,
    nameTag: {
      name: classTag(fullName, user.classYear),
      subtitle: nowJob ? `${nowJob.position}, ${nowJob.company}` : null,
    },
    worthALook,
  };
}

export async function finishOnboarding(userId: string, choices: OpenToChoices) {
  await updateProfileFields(userId, { openTo: openToPatch(choices) }, { allowNetId: false });
  await confirmQuestFields(userId, ["openTo"]);
  await markAlumniOnboarded(userId);
}

export async function confirmDetails(userId: string) {
  const user = await prisma.user.findUniqueOrThrow({
    where: { id: userId },
    select: { currentLocationGeonameId: true },
  });
  await confirmQuestFields(userId, [
    "classYear",
    "majors",
    "minors",
    "hometown",
    "work",
    "pastWork",
    "history",
    ...(user.currentLocationGeonameId !== null ? ["currentLocation"] : []),
  ]);
}

export async function saveAbout(
  userId: string,
  about: {
    funFact: string;
    outsideOfWork: string;
    askMeAbout: string[];
    linkedinUrl?: string;
    personalSite?: string;
    birthday?: string;
    dietaryRestrictions?: string;
    dietaryNone?: boolean;
  },
) {
  const { dietaryNone, ...fields } = about;
  const linkedinUrl = about.linkedinUrl === undefined ? undefined : normalizeLinkedinUrl(about.linkedinUrl);
  if (linkedinUrl === null) throw new BadRequestError(LINKEDIN_SHAPE_HINT);
  await updateProfileFields(userId, { ...fields, linkedinUrl }, { allowNetId: false });
  const dietChosen = dietaryNone === true || (fields.dietaryRestrictions ?? "").trim() !== "";
  await confirmQuestFields(userId, [
    "funFact",
    "outsideOfWork",
    "askMeAbout",
    "linkedinUrl",
    "personalSite",
    "birthday",
    ...(dietChosen ? ["dietaryRestrictions"] : []),
  ]);
  if (!dietChosen && fields.dietaryRestrictions !== undefined) await unconfirmQuestFields(userId, ["dietaryRestrictions"]);
}

export async function saveStudy(
  userId: string,
  input: { classYear: string; majors: string[]; minors: string[] },
) {
  await updateProfileFields(userId, input, { allowNetId: false });
  await confirmQuestFields(userId, ["classYear", "majors", "minors"]);
}

export async function saveBasedIn(
  userId: string,
  input: { currentLocation: string; currentLocationGeonameId: string },
) {
  await updateProfileFields(userId, input, { allowNetId: false });
  if (input.currentLocationGeonameId.trim() !== "") await confirmQuestFields(userId, ["currentLocation"]);
}

export async function saveHometown(userId: string, hometown: string) {
  await updateProfileFields(userId, { hometown }, { allowNetId: false });
  await confirmQuestFields(userId, ["hometown"]);
}

const MAX_WORK_TEXT = 120;

export type JobInput = {
  id?: string;
  position: string;
  company: string;
  location?: string;
  current: boolean;
  startYear?: string;
  endYear?: string;
};

function parseYear(raw: string | undefined, label: string): number | null {
  const text = (raw ?? "").trim();
  if (text === "") return null;
  const year = Number(text);
  if (!Number.isInteger(year) || year < 1900 || year > 2100) throw new BadRequestError(`${label} must be four digits.`);
  return year;
}

export async function saveJob(userId: string, input: JobInput) {
  const position = input.position.trim();
  const company = input.company.trim();
  const location = (input.location ?? "").trim();
  if (!position || !company) throw new BadRequestError("Add a role and a company.");
  if (position.length > MAX_WORK_TEXT || company.length > MAX_WORK_TEXT || location.length > MAX_WORK_TEXT) {
    throw new BadRequestError("Keep each answer under 120 characters.");
  }
  const startYear = parseYear(input.startYear, "Start year");
  const endYear = input.current ? null : parseYear(input.endYear, "Year you left");
  if (!input.current && endYear === null) throw new BadRequestError("Add the year you left.");
  if (startYear !== null && endYear !== null && startYear > endYear) {
    throw new BadRequestError("The start year can't be after the year you left.");
  }

  const existing = input.id
    ? await prisma.workExperience.findFirst({
        where: { id: input.id, userId },
        select: { startDate: true, endDate: true },
      })
    : null;
  if (input.id && !existing) throw new BadRequestError("That job isn't on your profile.");
  const keep = (date: Date | null | undefined, year: number | null) =>
    year === null ? null : date && date.getUTCFullYear() === year ? date : new Date(Date.UTC(year, 0, 1));
  const data = {
    position,
    company,
    location: location || null,
    startDate: keep(existing?.startDate, startYear),
    endDate: keep(existing?.endDate, endYear),
  };
  if (input.id) await updateWorkExperience({ userId, where: { id: input.id }, data });
  else await createWorkExperience({ userId, data });
}

export async function removeJob(userId: string, id: string) {
  await deleteWorkExperience({ userId, experienceId: id });
}

export async function saveWorkSlot(
  userId: string,
  input: { slot: "now" | "before"; id: string; position: string; company: string; year: string },
) {
  await saveJob(userId, {
    id: input.id || undefined,
    position: input.position,
    company: input.company,
    current: input.slot === "now",
    endYear: input.year,
  });
}
