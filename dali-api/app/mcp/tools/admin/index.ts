// MCP tool area: admin. Aggregated into app/mcp/registry.ts.
// Each tool file here exports McpTool entries; list them in the array below.

import type { McpTool } from "../../registry";

import { LIST_DOMAINS_TOOL, runListDomains } from "./list-domains";
import { SEND_ANNOUNCEMENT_TOOL, runSendAnnouncement } from "./send-announcement";
import { MANAGE_GROUP_TOOL, runManageGroup } from "./manage-group";
import { MANAGE_DOMAIN_LEAD_TOOL, runManageDomainLead } from "./manage-domain-lead";
import { LIST_AUDIT_LOGS_TOOL, runListAuditLogs } from "./list-audit-logs";
import { MANAGE_JOB_TOOL, runManageJob } from "./manage-job";
import { MANAGE_FEATURE_FLAG_TOOL, runManageFeatureFlag } from "./manage-feature-flag";
import { LIST_EMAIL_SENDERS_TOOL, runListEmailSenders } from "./list-email-senders";
import { LIST_EMAIL_TEMPLATES_TOOL, runListEmailTemplates } from "./list-email-templates";
import { MANAGE_EMAIL_TEMPLATE_TOOL, runManageEmailTemplate } from "./manage-email-template";
import { LIST_ANNOUNCEMENTS_TOOL, runListAnnouncements } from "./list-announcements";
import {
  MANAGE_EMAIL_SENDER_TOOL,
  runManageEmailSender,
} from "./manage-email-sender";
import {
  LIST_OUTBOUND_MESSAGES_TOOL,
  runListOutboundMessages,
} from "./list-outbound-messages";
import {
  MANAGE_OUTBOUND_MESSAGE_TOOL,
  runManageOutboundMessage,
} from "./manage-outbound-message";
import { LIST_ACTIVITIES_TOOL, runListActivities } from "./list-activities";
import { GET_ACTIVITY_TOOL, runGetActivity } from "./get-activity";
import { LIST_FEATURE_FLAGS_TOOL, runListFeatureFlags } from "./list-feature-flags";
import { LIST_JOBS_TOOL, runListJobs } from "./list-jobs";
import { MANAGE_ACTIVITY_TOOL, runManageActivity } from "./manage-activity";
import { LIST_AI_USAGE_TOOL, runListAiUsage } from "./list-ai-usage";
import { LIST_API_KEY_USAGE_TOOL, runListApiKeyUsage } from "./list-api-key-usage";
import {
  GET_ATTENDANCE_OVERVIEW_TOOL,
  runGetAttendanceOverview,
} from "./get-attendance-overview";
import { LIST_INFRASTRUCTURE_TOOL, runListInfrastructure } from "./list-infrastructure";
import {
  CREATE_PAYROLL_CSV_UPLOAD_TOOL,
  runCreatePayrollCsvUpload,
  IMPORT_PAYROLL_CSVS_TOOL,
  runImportPayrollCsvs,
} from "./payroll-import";
import { CREATE_MEMBER_TOOL, runCreateMember } from "./create-member";
import {
  BACKFILL_HIRING_CYCLE_TOOL,
  runBackfillHiringCycle,
} from "./backfill-hiring-cycle";
import { GET_BACKFILL_STATE_TOOL, runGetBackfillState } from "./get-backfill-state";

export const ADMIN_TOOLS: McpTool[] = [
  {
    def: CREATE_PAYROLL_CSV_UPLOAD_TOOL,
    run: (ctx, args) =>
      runCreatePayrollCsvUpload(ctx.user.id, args as Parameters<typeof runCreatePayrollCsvUpload>[1]),
  },
  {
    def: IMPORT_PAYROLL_CSVS_TOOL,
    run: (ctx, args) =>
      runImportPayrollCsvs(ctx.user.id, args as Parameters<typeof runImportPayrollCsvs>[1]),
  },
  {
    def: LIST_DOMAINS_TOOL,
    run: (ctx, args) => runListDomains(ctx.user.id, args as Parameters<typeof runListDomains>[1]),
  },
  {
    def: SEND_ANNOUNCEMENT_TOOL,
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    run: (ctx, args) => runSendAnnouncement(ctx.user.id, args as any),
  },
  {
    def: MANAGE_GROUP_TOOL,
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    run: (ctx, args) => runManageGroup(ctx, args as any),
  },
  {
    def: MANAGE_DOMAIN_LEAD_TOOL,
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    run: (ctx, args) => runManageDomainLead(ctx, args as any),
  },
  {
    def: LIST_AUDIT_LOGS_TOOL,
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    run: (ctx, args) => runListAuditLogs(ctx, args as any),
  },
  {
    def: MANAGE_JOB_TOOL,
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    run: (ctx, args) => runManageJob(ctx, args as any),
  },
  {
    def: MANAGE_FEATURE_FLAG_TOOL,
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    run: (ctx, args) => runManageFeatureFlag(ctx, args as any),
  },
  {
    def: LIST_EMAIL_SENDERS_TOOL,
    run: (ctx) => runListEmailSenders(ctx),
  },
  {
    def: LIST_EMAIL_TEMPLATES_TOOL,
    run: (ctx, args) => runListEmailTemplates(ctx, args as Parameters<typeof runListEmailTemplates>[1]),
  },
  {
    def: MANAGE_EMAIL_TEMPLATE_TOOL,
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    run: (ctx, args) => runManageEmailTemplate(ctx, args as any),
  },
  {
    def: LIST_ANNOUNCEMENTS_TOOL,
    run: (ctx, args) => runListAnnouncements(ctx, args as Parameters<typeof runListAnnouncements>[1]),
  },
  {
    def: MANAGE_EMAIL_SENDER_TOOL,
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    run: (ctx, args) => runManageEmailSender(ctx, args as any),
  },
  {
    def: LIST_OUTBOUND_MESSAGES_TOOL,
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    run: (ctx, args) => runListOutboundMessages(ctx, args as any),
  },
  {
    def: MANAGE_OUTBOUND_MESSAGE_TOOL,
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    run: (ctx, args) => runManageOutboundMessage(ctx, args as any),
  },
  { def: LIST_ACTIVITIES_TOOL, run: (ctx, args) => runListActivities(ctx, args as Parameters<typeof runListActivities>[1]) },
  { def: GET_ACTIVITY_TOOL, run: (ctx, args) => runGetActivity(ctx, args as { activityId: string }) },
  { def: LIST_FEATURE_FLAGS_TOOL, run: (ctx) => runListFeatureFlags(ctx) },
  { def: LIST_JOBS_TOOL, run: (ctx) => runListJobs(ctx) },
  {
    def: MANAGE_ACTIVITY_TOOL,
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    run: (ctx, args) => runManageActivity(ctx, args as any),
  },
  {
    def: LIST_AI_USAGE_TOOL,
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    run: (ctx, args) => runListAiUsage(ctx, args as any),
  },
  {
    def: LIST_API_KEY_USAGE_TOOL,
    run: (ctx, args) => runListApiKeyUsage(ctx, args as Parameters<typeof runListApiKeyUsage>[1]),
  },
  {
    def: GET_ATTENDANCE_OVERVIEW_TOOL,
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    run: (ctx, args) => runGetAttendanceOverview(ctx, args as any),
  },
  {
    def: LIST_INFRASTRUCTURE_TOOL,
    run: (ctx) => runListInfrastructure(ctx),
  },
  {
    def: CREATE_MEMBER_TOOL,
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    run: (ctx, args) => runCreateMember(ctx, args as any),
  },
  {
    def: BACKFILL_HIRING_CYCLE_TOOL,
    run: (ctx, args) => runBackfillHiringCycle(ctx, args),
  },
  {
    def: GET_BACKFILL_STATE_TOOL,
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    run: (ctx, args) => runGetBackfillState(ctx, args as any),
  },
];
