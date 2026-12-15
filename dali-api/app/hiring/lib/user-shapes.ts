import type { Prisma } from "~/generated/prisma/client";

// The only user fields hiring screens may send to a browser.

// A reviewer, interviewer or author: a lab member shown as a name and photo.
export const HIRING_STAFF_USER_SELECT = {
  id: true,
  firstName: true,
  lastName: true,
  daliEmail: true,
  photoUrl: true,
} satisfies Prisma.UserSelect;

// An applicant as review, interview and lead screens show them.
export const HIRING_APPLICANT_USER_SELECT = {
  id: true,
  firstName: true,
  lastName: true,
} satisfies Prisma.UserSelect;
