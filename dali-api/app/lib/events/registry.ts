import type { z } from "zod";
import { EVENT_AREAS, type EventArea, type EventDef } from "./types";
import { PROJECTS_EVENTS } from "./areas/projects";
import { CORE_EVENTS } from "./areas/core";
import { PARTNERS_EVENTS } from "./areas/partners";
import { EXPENSES_EVENTS } from "./areas/expenses";
import { PAYROLL_EVENTS } from "./areas/payroll";
import { INFRA_EVENTS } from "./areas/infra";
import { ADMIN_EVENTS } from "./areas/admin";
import { HIRING_EVENTS } from "./areas/hiring";
import { EDUCATION_EVENTS } from "./areas/education";
import { MENTORSHIP_EVENTS } from "./areas/mentorship";
import { MEMBERS_EVENTS } from "./areas/members";
import { ALUMNI_EVENTS } from "./areas/alumni";
import { JOURNEYS_EVENTS } from "./areas/journeys";
import { ACTIVITIES_EVENTS } from "./areas/activities";
import { COMMUNITY_EVENTS } from "./areas/community";
import { SIGNING_EVENTS } from "./areas/signing";
import { PAPERWORK_EVENTS } from "./areas/paperwork";
import { DRIVE_EVENTS } from "./areas/drive";
import { FORMS_EVENTS } from "./areas/forms";
import { RESOURCES_EVENTS } from "./areas/resources";
import { BLOG_EVENTS } from "./areas/blog";
import { COLLAB_EVENTS } from "./areas/collab";
import { COMMENTS_EVENTS } from "./areas/comments";
import { GALLERY_EVENTS } from "./areas/gallery";
import { CALENDAR_EVENTS } from "./areas/calendar";
import { ROOMS_EVENTS } from "./areas/rooms";
import { BOOKING_EVENTS } from "./areas/booking";
import { EMAIL_EVENTS } from "./areas/email";
import { MISC_EVENTS } from "./areas/misc";
import { SYSTEM_EVENTS } from "./areas/system";

export const AREA_EVENTS = {
  projects: PROJECTS_EVENTS,
  core: CORE_EVENTS,
  partners: PARTNERS_EVENTS,
  expenses: EXPENSES_EVENTS,
  payroll: PAYROLL_EVENTS,
  infra: INFRA_EVENTS,
  admin: ADMIN_EVENTS,
  hiring: HIRING_EVENTS,
  education: EDUCATION_EVENTS,
  mentorship: MENTORSHIP_EVENTS,
  members: MEMBERS_EVENTS,
  alumni: ALUMNI_EVENTS,
  journeys: JOURNEYS_EVENTS,
  activities: ACTIVITIES_EVENTS,
  community: COMMUNITY_EVENTS,
  signing: SIGNING_EVENTS,
  paperwork: PAPERWORK_EVENTS,
  drive: DRIVE_EVENTS,
  forms: FORMS_EVENTS,
  resources: RESOURCES_EVENTS,
  blog: BLOG_EVENTS,
  collab: COLLAB_EVENTS,
  comments: COMMENTS_EVENTS,
  gallery: GALLERY_EVENTS,
  calendar: CALENDAR_EVENTS,
  rooms: ROOMS_EVENTS,
  booking: BOOKING_EVENTS,
  email: EMAIL_EVENTS,
  misc: MISC_EVENTS,
  system: SYSTEM_EVENTS,
} as const satisfies Record<EventArea, Record<string, EventDef>>;

export const EVENTS = {
  ...PROJECTS_EVENTS,
  ...CORE_EVENTS,
  ...PARTNERS_EVENTS,
  ...EXPENSES_EVENTS,
  ...PAYROLL_EVENTS,
  ...INFRA_EVENTS,
  ...ADMIN_EVENTS,
  ...HIRING_EVENTS,
  ...EDUCATION_EVENTS,
  ...MENTORSHIP_EVENTS,
  ...MEMBERS_EVENTS,
  ...ALUMNI_EVENTS,
  ...JOURNEYS_EVENTS,
  ...ACTIVITIES_EVENTS,
  ...COMMUNITY_EVENTS,
  ...SIGNING_EVENTS,
  ...PAPERWORK_EVENTS,
  ...DRIVE_EVENTS,
  ...FORMS_EVENTS,
  ...RESOURCES_EVENTS,
  ...BLOG_EVENTS,
  ...COLLAB_EVENTS,
  ...COMMENTS_EVENTS,
  ...GALLERY_EVENTS,
  ...CALENDAR_EVENTS,
  ...ROOMS_EVENTS,
  ...BOOKING_EVENTS,
  ...EMAIL_EVENTS,
  ...MISC_EVENTS,
  ...SYSTEM_EVENTS,
} as const satisfies Record<string, EventDef>;

export type EventType = keyof typeof EVENTS;

export type EventData<T extends EventType> = z.input<(typeof EVENTS)[T]["data"]>;

type ActionsOfAudit<A> = A extends { action: infer X } ? X : A extends { actions: infer M } ? M[keyof M] : never;

export type ClaimedActionsOf<D> = {
  [K in keyof D]: D[K] extends { audit: infer A } ? ActionsOfAudit<A> : never;
}[keyof D];

export type ClaimedAuditAction = ClaimedActionsOf<typeof EVENTS>;

export function isEventType(type: string): type is EventType {
  return Object.hasOwn(EVENTS, type);
}

export function eventDef(type: EventType): EventDef {
  return EVENTS[type];
}

export { EVENT_AREAS };
