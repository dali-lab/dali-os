import type { AuditAction } from "~/lib/audit-actions";
import type { EventAudit } from "./types";

export function auditActionsOf(audit: false | EventAudit): AuditAction[] {
  if (!audit) return [];
  return "action" in audit ? [audit.action] : Object.values(audit.actions);
}

export function resolveAuditActions(audit: false | EventAudit, data: unknown): AuditAction[] {
  if (!audit) return [];
  if ("action" in audit) return [audit.action];
  const value = (data as Record<string, unknown> | null)?.[audit.field];
  const keys = Array.isArray(value) ? value : [value];
  return keys.flatMap((k) => (typeof k === "string" && Object.hasOwn(audit.actions, k) ? [audit.actions[k]!] : []));
}
