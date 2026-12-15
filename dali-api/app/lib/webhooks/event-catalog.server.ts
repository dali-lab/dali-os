import { AREA_EVENTS, EVENT_AREAS } from "~/lib/events/registry";
import type { EventArea } from "~/lib/events/types";

export const AREA_LABELS: Record<EventArea, string> = {
  projects: "Projects and tasks",
  core: "Core",
  partners: "Partners",
  expenses: "Expenses",
  payroll: "Payroll",
  infra: "Infrastructure",
  admin: "Admin",
  hiring: "Hiring",
  education: "Education",
  mentorship: "Mentorship",
  members: "Members",
  alumni: "Alumni",
  journeys: "Journeys",
  activities: "Activities",
  community: "Community",
  signing: "Signing",
  paperwork: "Paperwork",
  drive: "Drive",
  forms: "Forms",
  resources: "Resources",
  blog: "Blog",
  collab: "Documents",
  comments: "Comments",
  gallery: "Gallery",
  calendar: "Calendar",
  rooms: "Rooms",
  booking: "Booking links",
  email: "Email",
  misc: "Other",
  system: "System",
};

export type EventGroup = {
  area: EventArea;
  label: string;
  events: { type: string; label: string }[];
};

export function listEventGroups(): EventGroup[] {
  return EVENT_AREAS.filter((area) => area !== "system")
    .map((area) => ({
      area,
      label: AREA_LABELS[area],
      events: Object.entries(AREA_EVENTS[area] as Record<string, { label: string }>)
        .map(([type, def]) => ({ type, label: def.label }))
        .sort((a, b) => a.label.localeCompare(b.label)),
    }))
    .filter((group) => group.events.length > 0);
}
