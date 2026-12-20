// MCP `update_profile` — self-only profile field edit, on the shared
// updateProfileFields service (members/lib/profile-update.server.ts).
// Only the authenticated caller can edit their own profile (no Admin-as-others).
// Requires the `mcp:write` scope.
//
// Fields exposed here (all safe, same list as TEXT_FIELDS in profile-page.server.ts
// plus classYear and birthday):
//   firstName, lastName, pronouns, handle, timezone, photoUrl,
//   classYear, linkedinUrl, githubUsername, personalSite,
//   majors, minors, hometown, birthday, dietaryRestrictions, phoneNumber, personalEmail
//
// Excluded:
//   bio — lives in a Yjs/BlockNote collab doc; edit via the collab layer.
//   netId — CAS-authoritative; editing here risks unique-key conflicts.

import {
  updateProfileFields,
  ProfileConflictError,
  ProfileValidationError,
  type ProfileField,
} from "~/members/lib/profile-update.server";
import { prisma } from "~/lib/db.server";
import { McpInvalidError } from "../../errors";
import {
  GITHUB_USERNAME_HINT,
  LINKEDIN_SHAPE_HINT,
  NETID_HINT,
  PERSONAL_EMAIL_HINT,
  PERSONAL_SITE_HINT,
  PHONE_HINT,
} from "~/members/lib/profile-validation";

export const UPDATE_PROFILE_DEF = {
  name: "update_profile",
  description:
    "Edit your own profile fields. All fields are optional; provide only those you want to change. " +
    "firstName and lastName must both be non-empty if either is provided. " +
    "birthday must be YYYY-MM-DD. classYear must be 1900–2100. " +
    "An alum cannot set a classYear that would make them a current member again; Core changes that. " +
    "personalEmail must contain @. Empty string clears a nullable field. " +
    "hideActivity true hides your online presence from other members. " +
    "bio is a collaborative document and cannot be changed here.",
  inputSchema: {
    type: "object" as const,
    properties: {
      firstName: { type: "string", minLength: 1, description: "First name. Must be non-empty if provided." },
      lastName: { type: "string", minLength: 1, description: "Last name. Must be non-empty if provided." },
      pronouns: { type: "string", description: "Pronouns (e.g. they/them). Empty string clears." },
      handle: { type: "string", description: "Short profile handle ([a-z0-9_]). Normalized to lowercase. Empty string clears." },
      timezone: { type: "string", description: "IANA timezone (e.g. America/New_York). Must be a valid IANA zone." },
      photoUrl: { type: "string", description: "Profile photo URL. Empty string clears the current photo." },
      classYear: { type: "integer", minimum: 1900, maximum: 2100, description: "4-digit graduation year." },
      linkedinUrl: { type: "string", description: "LinkedIn profile URL. Empty string clears." },
      githubUsername: { type: "string", description: "GitHub username. Empty string clears." },
      personalSite: { type: "string", description: "Personal website URL. Empty string clears." },
      majors: { type: "array", items: { type: "string" }, maxItems: 4, description: "Majors, replacing the current list. Empty array clears." },
      minors: { type: "array", items: { type: "string" }, maxItems: 4, description: "Minors, replacing the current list. Empty array clears." },
      hometown: { type: "string", description: "Hometown. Empty string clears." },
      birthday: { type: "string", description: "Birthday in YYYY-MM-DD format. Empty string clears." },
      dietaryRestrictions: { type: "string", description: "Dietary restrictions / allergies. Empty string clears." },
      phoneNumber: { type: "string", description: "Phone number. Empty string clears." },
      personalEmail: { type: "string", description: "Personal (non-Dartmouth) email. Must contain @. Empty string clears." },
      hideActivity: { type: "boolean", description: "True to hide your activity from other members, false to show it." },
    },
    additionalProperties: false,
  },
  requiredScope: "mcp:write" as const,
};

type Input = {
  firstName?: string;
  lastName?: string;
  pronouns?: string;
  handle?: string;
  timezone?: string;
  photoUrl?: string;
  classYear?: number;
  linkedinUrl?: string;
  githubUsername?: string;
  personalSite?: string;
  majors?: string[];
  minors?: string[];
  hometown?: string;
  birthday?: string;
  dietaryRestrictions?: string;
  phoneNumber?: string;
  personalEmail?: string;
  hideActivity?: boolean;
};

const MESSAGES: Record<ProfileField, string> = {
  name: "firstName and lastName must both be non-empty if provided",
  personalEmail: PERSONAL_EMAIL_HINT,
  personalEmailTaken: "That personalEmail is already on another account",
  netIdFormat: NETID_HINT,
  githubUsername: GITHUB_USERNAME_HINT,
  linkedinUrl: LINKEDIN_SHAPE_HINT,
  phoneNumber: PHONE_HINT,
  personalSite: PERSONAL_SITE_HINT,
  timeZone: "That timezone isn't a recognized IANA zone",
  classYear: "classYear must be a 4-digit year between 1900 and 2100",
  birthday: "birthday must be a valid date in YYYY-MM-DD format",
  handle: "That handle is already taken",
  netId: "A unique constraint was violated",
  classYearLocked: "As an alum you can't set a classYear that would make you a current member again. Ask Core to change it",
  netIdLocked: "Ask Core to change your NetID",
  askMeAbout: "askMeAbout takes up to 10 topics of 40 characters each",
  study: "majors and minors take up to 4 entries of 60 characters each",
  textLength: "Text must be 300 characters or fewer",
  unique: "A unique constraint was violated",
};

type Updated = Awaited<ReturnType<typeof updateProfileFields>>["updated"];

export async function runUpdateProfile(userId: string, input: Input): Promise<{ ok: true; updated: Updated }> {
  const { timezone, hideActivity, ...rest } = input;
  try {
    const fields = { ...rest, ...(timezone !== undefined ? { timeZone: timezone } : {}) };
    const { updated } =
      Object.keys(fields).length > 0 || hideActivity === undefined
        ? await updateProfileFields(userId, fields, { allowNetId: false })
        : { updated: {} as Updated };
    if (hideActivity !== undefined) {
      await prisma.user.update({ where: { id: userId }, data: { hideActivity } });
    }
    const { timeZone, ...others } = updated;
    return {
      ok: true,
      updated: {
        ...others,
        ...(timeZone !== undefined ? { timezone: timeZone } : {}),
        ...(hideActivity !== undefined ? { hideActivity } : {}),
      },
    };
  } catch (e) {
    if (e instanceof ProfileValidationError || e instanceof ProfileConflictError) {
      throw new McpInvalidError(MESSAGES[e.field]);
    }
    throw e;
  }
}
