import type { EventRedactor, VisibilityRule } from "./types";
import { PROJECTS_VISIBILITY } from "./visibility/projects.server";
import { CORE_VISIBILITY } from "./visibility/core.server";
import { PARTNERS_VISIBILITY } from "./visibility/partners.server";
import { EXPENSES_VISIBILITY } from "./visibility/expenses.server";
import { PAYROLL_VISIBILITY } from "./visibility/payroll.server";
import { INFRA_VISIBILITY } from "./visibility/infra.server";
import { ADMIN_VISIBILITY } from "./visibility/admin.server";
import { HIRING_REDACTION, HIRING_VISIBILITY } from "./visibility/hiring.server";
import { EDUCATION_VISIBILITY } from "./visibility/education.server";
import { MENTORSHIP_VISIBILITY } from "./visibility/mentorship.server";
import { MEMBERS_VISIBILITY } from "./visibility/members.server";
import { ALUMNI_VISIBILITY } from "./visibility/alumni.server";
import { JOURNEYS_VISIBILITY } from "./visibility/journeys.server";
import { ACTIVITIES_VISIBILITY } from "./visibility/activities.server";
import { COMMUNITY_VISIBILITY } from "./visibility/community.server";
import { SIGNING_VISIBILITY } from "./visibility/signing.server";
import { PAPERWORK_VISIBILITY } from "./visibility/paperwork.server";
import { DRIVE_VISIBILITY } from "./visibility/drive.server";
import { FORMS_VISIBILITY } from "./visibility/forms.server";
import { RESOURCES_VISIBILITY } from "./visibility/resources.server";
import { BLOG_VISIBILITY } from "./visibility/blog.server";
import { COLLAB_VISIBILITY } from "./visibility/collab.server";
import { COMMENTS_VISIBILITY } from "./visibility/comments.server";
import { GALLERY_VISIBILITY } from "./visibility/gallery.server";
import { CALENDAR_VISIBILITY } from "./visibility/calendar.server";
import { ROOMS_VISIBILITY } from "./visibility/rooms.server";
import { BOOKING_VISIBILITY } from "./visibility/booking.server";
import { EMAIL_VISIBILITY } from "./visibility/email.server";
import { MISC_VISIBILITY } from "./visibility/misc.server";
import { SYSTEM_VISIBILITY } from "./visibility/system.server";

export const VISIBILITY: Record<string, VisibilityRule> = {
  ...PROJECTS_VISIBILITY,
  ...CORE_VISIBILITY,
  ...PARTNERS_VISIBILITY,
  ...EXPENSES_VISIBILITY,
  ...PAYROLL_VISIBILITY,
  ...INFRA_VISIBILITY,
  ...ADMIN_VISIBILITY,
  ...HIRING_VISIBILITY,
  ...EDUCATION_VISIBILITY,
  ...MENTORSHIP_VISIBILITY,
  ...MEMBERS_VISIBILITY,
  ...ALUMNI_VISIBILITY,
  ...JOURNEYS_VISIBILITY,
  ...ACTIVITIES_VISIBILITY,
  ...COMMUNITY_VISIBILITY,
  ...SIGNING_VISIBILITY,
  ...PAPERWORK_VISIBILITY,
  ...DRIVE_VISIBILITY,
  ...FORMS_VISIBILITY,
  ...RESOURCES_VISIBILITY,
  ...BLOG_VISIBILITY,
  ...COLLAB_VISIBILITY,
  ...COMMENTS_VISIBILITY,
  ...GALLERY_VISIBILITY,
  ...CALENDAR_VISIBILITY,
  ...ROOMS_VISIBILITY,
  ...BOOKING_VISIBILITY,
  ...EMAIL_VISIBILITY,
  ...MISC_VISIBILITY,
  ...SYSTEM_VISIBILITY,
};

/** By visibility rule: what to take out of an event for a viewer who may see it. */
export const REDACTION: Record<string, EventRedactor> = { ...HIRING_REDACTION };
