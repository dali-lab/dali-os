import { prisma } from "~/lib/db.server";
import { emit, memberActor, withEventsTx, type EventTx } from "~/lib/events/emit.server";
import { BadRequestError, ConflictError } from "~/lib/http-error";
import { geocodePlace } from "~/lib/geocode.server";
import { getCity } from "~/lib/places/cities.server";
import { normalizeHandle } from "~/lib/handle.server";
import { uniqueViolationFields } from "~/lib/prisma-errors";
import { isValidTimezone } from "~/lib/timezone";
import { isCore } from "~/lib/roles";
import { resolveMembershipStatus } from "~/lib/membership-status.server";
import {
  MAX_ASK_ME_ABOUT,
  MAX_ASK_ME_ABOUT_LENGTH,
  MAX_LONG_TEXT,
  MAX_LAB_GREETING,
  MAX_STUDY_ITEMS,
  MAX_STUDY_LENGTH,
} from "~/members/lib/profile-limits";
import {
  checkGithubUsername,
  checkLinkedinUrl,
  checkNetId,
  checkPersonalEmail,
  checkPersonalSite,
  checkPhoneNumber,
  type Checked,
} from "~/members/lib/profile-validation";

export type ProfileField =
  | "name"
  | "personalEmail"
  | "timeZone"
  | "classYear"
  | "birthday"
  | "handle"
  | "netId"
  | "netIdFormat"
  | "githubUsername"
  | "linkedinUrl"
  | "phoneNumber"
  | "personalSite"
  | "classYearLocked"
  | "netIdLocked"
  | "askMeAbout"
  | "study"
  | "textLength"
  | "unique"
  | "personalEmailTaken";

export class ProfileValidationError extends BadRequestError {
  constructor(
    public field: ProfileField,
    message: string,
  ) {
    super(message);
    this.name = "ProfileValidationError";
  }
}

export class ProfileConflictError extends ConflictError {
  constructor(
    public field: "handle" | "netId" | "unique" | "personalEmailTaken",
    message: string,
  ) {
    super(message);
    this.name = "ProfileConflictError";
  }
}

const NULLABLE_TEXT = [
  "pronouns",
  "hometown",
  "currentLocation",
  "dietaryRestrictions",
  "funFact",
  "outsideOfWork",
  "labGreeting",
  "photoUrl",
] as const;

const CHECKED_TEXT = {
  githubUsername: checkGithubUsername,
  linkedinUrl: checkLinkedinUrl,
  phoneNumber: checkPhoneNumber,
  personalSite: checkPersonalSite,
} satisfies Record<string, (raw: string) => Checked>;

export const OPEN_TO_COLUMNS = {
  coffeeChats: "openToCoffeeChats",
  resumeReviews: "openToResumeReviews",
  portfolioReviews: "openToPortfolioReviews",
  mentoring: "openToMentoring",
  speaking: "openToSpeaking",
} as const;

export type OpenToKey = keyof typeof OPEN_TO_COLUMNS;


export function normalizeList(raw: readonly string[]): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const item of raw) {
    const topic = item.trim().replace(/\s+/g, " ");
    if (topic === "" || seen.has(topic.toLowerCase())) continue;
    seen.add(topic.toLowerCase());
    out.push(topic);
  }
  return out;
}

export type ProfilePatch = Partial<
  Record<
    | "firstName"
    | "lastName"
    | "timeZone"
    | "handle"
    | "netId"
    | "personalEmail"
    | "preferredEmail"
    | "birthday"
    | "currentLocationGeonameId"
    | (typeof NULLABLE_TEXT)[number]
    | keyof typeof CHECKED_TEXT,
    string
  >
> & {
  classYear?: number | string | null;
  askMeAbout?: string[];
  majors?: string[];
  minors?: string[];
  openTo?: Partial<Record<OpenToKey, boolean>>;
};

export type ProfileUpdateResult = {
  updated: Record<string, string | number | boolean | string[] | null>;
};

const NO_LOCATION = {
  currentLocationLat: null,
  currentLocationLng: null,
  currentLocationCity: null,
  currentLocationRegion: null,
  currentLocationCountry: null,
  currentLocationGeonameId: null,
};

async function applyLocation(
  targetId: string,
  patch: ProfilePatch,
  data: Record<string, string | number | boolean | string[] | Date | null>,
  updated: ProfileUpdateResult["updated"],
) {
  const text = data.currentLocation;
  if (typeof text !== "string") {
    Object.assign(data, NO_LOCATION);
    return;
  }
  const picked = Number(patch.currentLocationGeonameId);
  const city = Number.isInteger(picked) && picked > 0 ? getCity(picked) : null;
  if (city) {
    data.currentLocation = updated.currentLocation = city.label;
    Object.assign(data, {
      currentLocationLat: city.lat,
      currentLocationLng: city.lng,
      currentLocationCity: city.name,
      currentLocationRegion: city.region || null,
      currentLocationCountry: city.country,
      currentLocationGeonameId: city.geonameId,
    });
    return;
  }
  const before = await prisma.user.findUnique({
    where: { id: targetId },
    select: { currentLocation: true },
  });
  if ((before?.currentLocation ?? null) === text) return;
  const found = await geocodePlace(text);
  Object.assign(data, {
    currentLocationLat: found?.lat ?? null,
    currentLocationLng: found?.lng ?? null,
    currentLocationCity: found?.city ?? null,
    currentLocationRegion: found?.region ?? null,
    currentLocationCountry: found?.country ?? null,
    currentLocationGeonameId: null,
  });
}

function sameValue(a: unknown, b: unknown): boolean {
  if (a instanceof Date || b instanceof Date) {
    return a instanceof Date && b instanceof Date && a.getTime() === b.getTime();
  }
  if (Array.isArray(a) && Array.isArray(b)) return a.length === b.length && a.every((v, i) => v === b[i]);
  return (a ?? null) === (b ?? null);
}

// Class year and NetID feed the membership status sync, so these edits need Core.
async function assertStatusInputsEditable(
  targetId: string,
  data: Record<string, unknown>,
  actorId: string,
  request?: Request,
): Promise<void> {
  if (!("classYear" in data) && !("netId" in data)) return;
  const row = await prisma.user.findUnique({
    where: { id: targetId },
    select: {
      classYear: true,
      netId: true,
      membershipStatus: true,
      membershipStatusOverride: true,
      graduatedAt: true,
      dartmouthIsAlum: true,
      dartmouthIsStudent: true,
      dartmouthAffiliation: true,
      dartmouthDepartmentClass: true,
    },
  });
  if (!row) return;
  const inputs = {
    membershipStatusOverride: row.membershipStatusOverride ?? null,
    graduatedAt: row.graduatedAt ?? null,
    classYear: row.classYear ?? null,
    dartmouthIsAlum: row.dartmouthIsAlum ?? null,
    dartmouthIsStudent: row.dartmouthIsStudent ?? null,
    dartmouthAffiliation: row.dartmouthAffiliation ?? null,
    dartmouthDepartmentClass: row.dartmouthDepartmentClass ?? null,
  };
  const now = new Date();
  const alum = row.membershipStatus === "Alumni" || resolveMembershipStatus(inputs, now) === "Alumni";
  const netIdBlocked =
    "netId" in data && data.netId !== (row.netId ?? null) && ((row.netId ?? null) !== null || alum);
  const classYearBlocked =
    "classYear" in data &&
    data.classYear !== inputs.classYear &&
    alum &&
    resolveMembershipStatus({ ...inputs, classYear: data.classYear as number | null }, now) !== "Alumni";
  if (!netIdBlocked && !classYearBlocked) return;
  if (await isCore(actorId, request)) return;
  if (netIdBlocked) throw new ProfileValidationError("netIdLocked", "Ask Core to change your NetID.");
  throw new ProfileValidationError(
    "classYearLocked",
    "That class year would make you a current member again. Ask Core to change it.",
  );
}

export async function updateProfileFields(
  targetId: string,
  patch: ProfilePatch,
  { allowNetId, actorId, request }: { allowNetId: boolean; actorId?: string; request?: Request },
  tx?: EventTx,
): Promise<ProfileUpdateResult> {
  const data: Record<string, string | number | boolean | string[] | Date | null> = {};
  const updated: ProfileUpdateResult["updated"] = {};
  const trimmed = (v: string) => v.trim();

  if (patch.firstName !== undefined || patch.lastName !== undefined) {
    const firstName = trimmed(patch.firstName ?? "");
    const lastName = trimmed(patch.lastName ?? "");
    if (!firstName || !lastName) {
      throw new ProfileValidationError("name", "First and last name are required.");
    }
    data.firstName = updated.firstName = firstName;
    data.lastName = updated.lastName = lastName;
  }

  for (const field of NULLABLE_TEXT) {
    const raw = patch[field];
    if (raw !== undefined) {
      const val = trimmed(raw);
      data[field] = updated[field] = val === "" ? null : val;
    }
  }

  if (patch.labGreeting !== undefined && patch.labGreeting.trim().length > MAX_LAB_GREETING) {
    throw new ProfileValidationError("textLength", `Keep your lab greeting under ${MAX_LAB_GREETING} characters.`);
  }

  for (const field of Object.keys(CHECKED_TEXT) as (keyof typeof CHECKED_TEXT)[]) {
    const raw = patch[field];
    if (raw === undefined) continue;
    const result = CHECKED_TEXT[field](raw);
    if (!result.ok) throw new ProfileValidationError(field, result.error);
    data[field] = updated[field] = result.value === "" ? null : result.value;
  }

  for (const field of ["funFact", "outsideOfWork"] as const) {
    const val = patch[field];
    if (val !== undefined && val.trim().length > MAX_LONG_TEXT) {
      throw new ProfileValidationError("textLength", `Keep it under ${MAX_LONG_TEXT} characters.`);
    }
  }

  if (patch.askMeAbout !== undefined) {
    const topics = normalizeList(patch.askMeAbout);
    if (topics.length > MAX_ASK_ME_ABOUT || topics.some((t) => t.length > MAX_ASK_ME_ABOUT_LENGTH)) {
      throw new ProfileValidationError(
        "askMeAbout",
        `Pick up to ${MAX_ASK_ME_ABOUT} topics, ${MAX_ASK_ME_ABOUT_LENGTH} characters each.`,
      );
    }
    data.askMeAbout = updated.askMeAbout = topics;
  }

  for (const field of ["majors", "minors"] as const) {
    const raw = patch[field];
    if (raw === undefined) continue;
    const items = normalizeList(raw);
    if (items.length > MAX_STUDY_ITEMS || items.some((t) => t.length > MAX_STUDY_LENGTH)) {
      throw new ProfileValidationError(
        "study",
        `Add up to ${MAX_STUDY_ITEMS} ${field}, ${MAX_STUDY_LENGTH} characters each.`,
      );
    }
    data[field] = updated[field] = items;
    if (field === "majors") data.major = items.length > 0 ? items.join(", ") : null;
  }

  if (patch.openTo !== undefined) {
    for (const key of Object.keys(OPEN_TO_COLUMNS) as OpenToKey[]) {
      const on = patch.openTo[key];
      if (typeof on === "boolean") data[OPEN_TO_COLUMNS[key]] = updated[OPEN_TO_COLUMNS[key]] = on;
    }
  }

  if (patch.handle !== undefined) {
    const normalized = normalizeHandle(trimmed(patch.handle));
    data.handle = updated.handle = normalized === "" ? null : normalized;
  }

  if (allowNetId && patch.netId !== undefined) {
    const result = checkNetId(patch.netId);
    if (!result.ok) throw new ProfileValidationError("netIdFormat", result.error);
    data.netId = updated.netId = result.value === "" ? null : result.value;
  }

  if (patch.personalEmail !== undefined) {
    const result = checkPersonalEmail(patch.personalEmail);
    if (!result.ok) throw new ProfileValidationError("personalEmail", result.error);
    data.personalEmail = updated.personalEmail = result.value === "" ? null : result.value;
  }

  if (patch.preferredEmail !== undefined) {
    const val = trimmed(patch.preferredEmail).toLowerCase();
    if (val !== "" && !val.includes("@")) {
      throw new ProfileValidationError("personalEmail", "Primary email looks malformed.");
    }
    data.preferredEmail = updated.preferredEmail = val === "" ? null : val;
  }

  if (patch.timeZone !== undefined) {
    const tz = trimmed(patch.timeZone);
    if (tz !== "" && !isValidTimezone(tz)) {
      throw new ProfileValidationError("timeZone", "That timezone isn't a recognized IANA zone.");
    }
    data.timeZone = updated.timeZone = tz === "" ? null : tz;
  }

  if (patch.classYear !== undefined) {
    const raw = typeof patch.classYear === "string" ? patch.classYear.trim() : patch.classYear;
    if (raw === "" || raw === null) {
      data.classYear = updated.classYear = null;
    } else {
      const n = Number(raw);
      if (!Number.isInteger(n) || n < 1900 || n > 2100) {
        throw new ProfileValidationError("classYear", "Class year must be a 4-digit year.");
      }
      data.classYear = updated.classYear = n;
    }
  }

  if (patch.birthday !== undefined) {
    const raw = trimmed(patch.birthday);
    if (raw === "") {
      data.birthday = updated.birthday = null;
    } else {
      const d = new Date(`${raw}T00:00:00Z`);
      if (Number.isNaN(d.getTime())) {
        throw new ProfileValidationError("birthday", "Birthday must be a valid date.");
      }
      data.birthday = d;
      updated.birthday = raw;
    }
  }

  if (Object.keys(data).length === 0) return { updated };

  await assertStatusInputsEditable(targetId, data, actorId ?? targetId, request);

  if (patch.currentLocation !== undefined) {
    await applyLocation(targetId, patch, data, updated);
  }

  try {
    await withEventsTx(tx, async (db) => {
      const fieldKeys = Object.keys(updated);
      const before = (await db.user.findUnique({
        where: { id: targetId },
        select: Object.fromEntries(fieldKeys.map((k) => [k, true])),
      })) as Record<string, unknown> | null;
      await db.user.update({ where: { id: targetId }, data });
      const changed = fieldKeys.filter((k) => !sameValue(before?.[k], data[k]));
      if (changed.length === 0) return;
      await emit(db, {
        type: "member.profile.updated",
        entityId: targetId,
        actor: memberActor(actorId ?? targetId),
        data: { fields: changed },
        request,
      });
    });
  } catch (e) {
    const fields = uniqueViolationFields(e);
    if (fields.some((f) => f.includes("handle"))) {
      throw new ProfileConflictError("handle", "That handle is already taken.");
    }
    if (fields.some((f) => f.includes("netId"))) {
      throw new ProfileConflictError("netId", "That NetID is already on another account.");
    }
    if (fields.some((f) => f.includes("personalEmail"))) {
      throw new ProfileConflictError("personalEmailTaken", "That personal email is already on another account.");
    }
    if (typeof e === "object" && e !== null && (e as { code?: unknown }).code === "P2002") {
      throw new ProfileConflictError("unique", "A unique constraint was violated.");
    }
    throw e;
  }

  return { updated };
}
