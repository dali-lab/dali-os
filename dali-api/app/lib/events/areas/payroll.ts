import { z } from "zod";
import type { EventDef } from "../types";

const entryView = z.object({
  userId: z.string(),
  source: z.enum(["Manual", "Meeting"]),
  date: z.string(),
  hours: z.number(),
  projectId: z.string().nullable(),
});

const budgetKey = { projectId: z.string().nullable(), chartString: z.string(), termId: z.string() };

export const PAYROLL_EVENTS = {
  "time_entry.created": {
    label: "Time entry logged",
    area: "payroll",
    entity: "TimeEntry",
    data: entryView,
    visibility: "payroll-time-entry-owner",
    audit: false,
  },
  "time_entry.updated": {
    label: "Time entry changed",
    area: "payroll",
    entity: "TimeEntry",
    data: entryView,
    visibility: "payroll-time-entry-owner",
    audit: false,
  },
  "time_entry.deleted": {
    label: "Time entry removed",
    area: "payroll",
    entity: "TimeEntry",
    data: z.object({ userId: z.string(), source: z.enum(["Manual", "Meeting"]) }),
    visibility: "payroll-time-entry-owner",
    audit: false,
  },
  "timesheet.extension.connected": {
    label: "JobX extension connected",
    area: "payroll",
    entity: "User",
    data: z.object({ userId: z.string() }),
    visibility: "payroll-time-entry-owner",
    audit: false,
  },
  "payroll.period.imported": {
    label: "Payroll period imported",
    area: "payroll",
    entity: "PayPeriod",
    data: z.object({
      kind: z.enum(["Timesheet", "Notes"]),
      rowsCreated: z.number().int(),
      rowsSkippedDuplicates: z.number().int(),
      rowsDeletedPrior: z.number().int(),
    }),
    visibility: "payroll-admin",
    audit: { action: "payroll.upload" },
  },
  "budget.entry.revenue_set": {
    label: "Budget revenue set",
    area: "payroll",
    entity: "BudgetEntry",
    data: z.object({ ...budgetKey, before: z.number().nullable(), after: z.number() }),
    visibility: "payroll-admin",
    audit: { action: "payroll.budget.revenue" },
  },
  "budget.entry.chart_string_changed": {
    label: "Budget chart string changed",
    area: "payroll",
    entity: "BudgetEntry",
    data: z.object({ projectId: z.string().nullable(), termId: z.string(), from: z.string(), to: z.string() }),
    visibility: "payroll-admin",
    audit: { action: "payroll.budget.chartstring" },
  },
  "budget.entry.project_type_set": {
    label: "Budget project type set",
    area: "payroll",
    entity: "BudgetEntry",
    data: z.object({ ...budgetKey, projectType: z.string().nullable() }),
    visibility: "payroll-admin",
    audit: { action: "payroll.budget.project-type" },
  },
  "budget.entry.deleted": {
    label: "Budget entry deleted",
    area: "payroll",
    entity: "BudgetEntry",
    data: z.object(budgetKey),
    visibility: "payroll-admin",
    audit: { action: "payroll.budget.entry.delete" },
  },
  "budget.note.set": {
    label: "Budget note changed",
    area: "payroll",
    entity: "BudgetNote",
    data: z.object({ ...budgetKey, cleared: z.boolean() }),
    visibility: "payroll-admin",
    audit: { action: "payroll.budget.note" },
  },
} as const satisfies Record<string, EventDef>;
