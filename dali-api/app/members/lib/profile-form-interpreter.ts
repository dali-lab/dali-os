// Maps a "New Member Profile" form submission's answers onto User profile
// fields. Used by the onboarding flow: an accepted applicant gets a form-backed
// welcome notification whose form collects their personal info; on submit we
// interpret the answers into a User update. Pure (no DB/HTTP) so it's fully
// unit-testable, mirroring projects/lib/bid-form-interpreter.ts.
//
// The onboarding form's questions use well-known KEYS (stable across label
// edits) that map 1:1 to User columns. Unknown keys are ignored; blank answers
// are skipped (left unchanged on the user) rather than nulling existing data.

import { splitList } from "~/members/lib/list-input";
import { uniqueViolationFields } from "~/lib/prisma-errors";
import {
  checkGithubUsername,
  checkLinkedinUrl,
  checkNetId,
  checkPersonalEmail,
  checkPhoneNumber,
  type Checked,
} from "~/members/lib/profile-validation";

// Question key -> User string field. The onboarding form must use these keys.
const STRING_FIELDS: Record<string, string> = {
  "profile.pronouns": "pronouns",
  "profile.hometown": "hometown",
  "profile.photoUrl": "photoUrl",
  // Onboarding profile additions.
  "profile.nameOnFile": "nameOnFile",
  "profile.ethnicity": "ethnicity",
  "profile.dietaryRestrictions": "dietaryRestrictions",
};

// "profile.collegeId" is the legacy key for the NetID question.
const CHECKED_FIELDS: Record<string, { field: keyof ProfileUpdate; check: (raw: string) => Checked }> = {
  "profile.githubUsername": { field: "githubUsername", check: checkGithubUsername },
  "profile.linkedinUrl": { field: "linkedinUrl", check: checkLinkedinUrl },
  "profile.collegeId": { field: "netId", check: checkNetId },
  "profile.phoneNumber": { field: "phoneNumber", check: checkPhoneNumber },
  "profile.personalEmail": { field: "personalEmail", check: checkPersonalEmail },
};

const MAJOR_KEY = "profile.major";
const CLASS_YEAR_KEY = "profile.classYear";
const BIRTHDAY_KEY = "profile.birthday";

export type ProfileUpdate = {
  pronouns?: string;
  major?: string;
  majors?: string[];
  hometown?: string;
  photoUrl?: string;
  githubUsername?: string;
  linkedinUrl?: string;
  personalEmail?: string;
  classYear?: number;
  nameOnFile?: string;
  netId?: string;
  phoneNumber?: string;
  ethnicity?: string;
  dietaryRestrictions?: string;
  birthday?: Date;
};

export type ProfileInterpretResult =
  | { ok: true; update: ProfileUpdate }
  | { ok: false; error: string };

const TAKEN_MESSAGES: [field: string, message: string][] = [
  ["personalEmail", "That personal email is already on another account. Use a different one, or ask Core for help."],
  ["netId", "That NetID is already on another account. Check it, or ask Core for help."],
];

export function profileFieldTaken(err: unknown): string | null {
  const fields = uniqueViolationFields(err);
  return TAKEN_MESSAGES.find(([field]) => fields.some((f) => f.includes(field)))?.[1] ?? null;
}

function asTrimmed(v: unknown): string {
  return typeof v === "string" ? v.trim() : "";
}

// Build a User-update partial from the answers. Only non-blank answers are
// written, so submitting a sparse form never wipes fields the member already
// has. classYear is validated as a 4-digit year (mirrors members.$id.tsx).
export function interpretProfileForm(
  answers: Record<string, unknown>,
  now: Date = new Date(),
): ProfileInterpretResult {
  const update: ProfileUpdate = {};

  for (const [key, field] of Object.entries(STRING_FIELDS)) {
    const value = asTrimmed(answers[key]);
    if (value !== "") (update as Record<string, unknown>)[field] = value;
  }

  for (const [key, { field, check }] of Object.entries(CHECKED_FIELDS)) {
    const result = check(asTrimmed(answers[key]));
    if (!result.ok) return { ok: false, error: result.error };
    if (result.value !== "") (update as Record<string, unknown>)[field] = result.value;
  }

  const majorRaw = asTrimmed(answers[MAJOR_KEY]);
  if (majorRaw !== "") {
    update.majors = splitList(majorRaw);
    update.major = update.majors.join(", ");
  }

  const classYearRaw = asTrimmed(answers[CLASS_YEAR_KEY]);
  if (classYearRaw !== "") {
    const n = Number(classYearRaw);
    if (!Number.isInteger(n) || n < 1900 || n > 2100) {
      return { ok: false, error: "Class year must be a 4-digit year." };
    }
    const year = now.getUTCFullYear();
    if (n < year - 10 || n > year + 8) {
      return { ok: false, error: `Class year must be between ${year - 10} and ${year + 8}.` };
    }
    update.classYear = n;
  }

  // Birthday: accept a YYYY-MM-DD date string. Store at UTC midnight so there's
  // no timezone drift on a date-only value. Round-trip the parsed components so
  // impossible dates (e.g. 2004-02-31, which Date silently rolls to Mar 2) are
  // rejected rather than quietly shifted.
  const birthdayRaw = asTrimmed(answers[BIRTHDAY_KEY]);
  if (birthdayRaw !== "") {
    const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(birthdayRaw);
    const d = m ? new Date(`${birthdayRaw}T00:00:00.000Z`) : null;
    const valid =
      m &&
      d &&
      !Number.isNaN(d.getTime()) &&
      d.getUTCFullYear() === Number(m[1]) &&
      d.getUTCMonth() + 1 === Number(m[2]) &&
      d.getUTCDate() === Number(m[3]);
    if (!valid) {
      return { ok: false, error: "Birthday must be a valid date (YYYY-MM-DD)." };
    }
    const age = now.getUTCFullYear() - d.getUTCFullYear();
    if (d.getTime() > now.getTime() || age < 13 || age > 100) {
      return { ok: false, error: "Check your birthday: it should be your date of birth, as YYYY-MM-DD." };
    }
    update.birthday = d;
  }

  return { ok: true, update };
}
