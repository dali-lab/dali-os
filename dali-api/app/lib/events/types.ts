import type { z } from "zod";
import type { AuditAction } from "~/lib/audit-actions";

export const EVENT_AREAS = [
  "projects",
  "core",
  "partners",
  "expenses",
  "payroll",
  "infra",
  "admin",
  "hiring",
  "education",
  "mentorship",
  "members",
  "alumni",
  "journeys",
  "activities",
  "community",
  "signing",
  "paperwork",
  "drive",
  "forms",
  "resources",
  "blog",
  "collab",
  "comments",
  "gallery",
  "calendar",
  "rooms",
  "booking",
  "email",
  "misc",
  "system",
] as const;

export type EventArea = (typeof EVENT_AREAS)[number];

export type EventAudit =
  | { action: AuditAction }
  | { field: string; actions: Readonly<Record<string, AuditAction>> };

export type EventDef = {
  label: string;
  area: EventArea;
  entity: string;
  data: z.ZodType;
  visibility: string;
  audit: false | EventAudit;
};

export type EventActorKind = "member" | "service" | "system";

export type EventRow = {
  id: string;
  type: string;
  entityType: string;
  entityId: string;
  actorId: string | null;
  actorKind: EventActorKind;
  data: unknown;
  occurredAt: Date;
  position: bigint | null;
};

export type EventViewer = { userId: string };

/** Returns the event as this viewer may read it. */
export type EventRedactor = (event: EventRow, viewer: EventViewer, request: Request) => Promise<EventRow>;

export type VisibilityRule = ((event: EventRow, viewer: EventViewer, request: Request) => Promise<boolean>) & {
  keyFields?: readonly string[];
};
