import type { UserRoles } from "~/lib/roles";
import type { McpToolDef } from "./registry";

export type McpAudience = "core" | "admin";

export type McpToolAnnotations = {
  readOnlyHint: boolean;
  destructiveHint?: boolean;
  openWorldHint?: boolean;
};

const AUDIENCE_ALLOWS: Record<McpAudience, (roles: UserRoles) => boolean> = {
  core: (r) => r.isCore,
  admin: (r) => r.isAdmin,
};

const byAudience = (audience: McpAudience, names: string[]) =>
  Object.fromEntries(names.map((n) => [n, audience] as const));

// Only tools whose own gate rejects everyone outside the audience, whatever the args.
export const TOOL_AUDIENCE: Record<string, McpAudience> = {
  ...byAudience("core", [
    "apply_doc_tag",
    "correct_assignment_level",
    "create_member",
    "create_project",
    "evaluate_partner_application",
    "finalize_staffing",
    "get_activity",
    "get_attendance_overview",
    "get_partner_application",
    "get_partner_org",
    "get_partner_pipeline",
    "get_partner_sow",
    "get_signed_document_admin",
    "get_staffing_board",
    "grant_ce_credit",
    "issue_term_agreements",
    "list_activities",
    "list_agreement_signatures",
    "list_agreements",
    "list_ai_usage",
    "list_alumni_roster",
    "list_outreach_alumni",
    "list_announcements",
    "list_audit_logs",
    "list_ce_compliance",
    "list_core_milestones",
    "list_infrastructure",
    "list_waitlist",
    "list_domains",
    "list_email_senders",
    "list_email_templates",
    "list_feature_flags",
    "list_infrastructure",
    "list_jobs",
    "list_outbound_messages",
    "list_partner_activity",
    "list_partner_applications",
    "list_partner_contacts",
    "list_partner_orgs",
    "list_project_chart_strings",
    "list_project_templates",
    "manage_activity",
    "manage_agreement",
    "manage_alumni_initiative",
    "manage_core_milestone",
    "manage_doc_tags",
    "manage_email_sender",
    "manage_email_template",
    "manage_feature_flag",
    "manage_job",
    "manage_mentor_note_template",
    "manage_offering_instructors",
    "manage_mentorship_pair",
    "manage_outbound_message",
    "manage_outreach_alum",
    "manage_partner_application",
    "manage_partner_contact",
    "manage_partner_invoice",
    "manage_partner_meeting",
    "manage_partner_member",
    "manage_partner_org",
    "manage_partner_project_link",
    "manage_project_template",
    "manage_staffing",
    "moderate_gallery_post",
    "promote_partner_application",
    "remind_agreement_signers",
    "remind_ce_noncompliant",
    "respond_partner_meeting_request",
    "send_announcement",
    "set_partner_application_scope",
    "set_project_chart_string",
  ]),
  ...byAudience("admin", [
    "backfill_hiring_cycle",
    "create_payroll_csv_upload",
    "get_backfill_state",
    "import_payroll_csvs",
    "list_api_key_usage",
    "manage_domain_lead",
    "manage_group",
  ]),
};

// Writes that only add records. Every other write keeps MCP's destructive default.
export const ADDITIVE_TOOLS = new Set<string>([
  "book_room",
  "check_in",
  "create_card_statement_upload",
  "create_drive_file_upload",
  "create_expense_receipt_upload",
  "create_gallery_upload",
  "create_member",
  "create_page",
  "create_payroll_csv_upload",
  "create_project",
  "create_project_file_upload",
  "draft_mail",
  "grant_ce_credit",
  "issue_term_agreements",
  "name_collab_version",
  "post_education_announcement",
  "remind_ce_noncompliant",
  "schedule_meeting",
  "send_announcement",
  "sign_document",
  "submit_form",
  "upload_drive_file",
  "upload_project_file",
]);

// Tools that email, notify, invite or reach an outside system (Google, Slack, GitHub, Gmail).
export const OPEN_WORLD_TOOLS = new Set<string>([
  "cancel_meeting",
  "close_out_education_offering",
  "comment_on_mail_thread",
  "decide_education_application",
  "draft_mail",
  "finalize_staffing",
  "issue_term_agreements",
  "label_mail_thread",
  "manage_agreement",
  "manage_email_template",
  "manage_gallery_post",
  "manage_my_education_application",
  "manage_offering_instructors",
  "manage_outbound_message",
  "manage_partner_meeting",
  "manage_partner_member",
  "manage_task",
  "post_education_announcement",
  "remind_agreement_signers",
  "remind_ce_noncompliant",
  "remind_form_respondents",
  "respond_partner_meeting_request",
  "review_journey_submission",
  "rsvp_to_notification",
  "schedule_meeting",
  "send_announcement",
]);

export function audienceAllows(toolName: string, roles: UserRoles): boolean {
  const audience = TOOL_AUDIENCE[toolName];
  return audience === undefined || AUDIENCE_ALLOWS[audience](roles);
}

export function toolAnnotations(def: McpToolDef): McpToolAnnotations {
  if (def.requiredScope === "mcp:read") return { readOnlyHint: true };
  return {
    readOnlyHint: false,
    destructiveHint: !ADDITIVE_TOOLS.has(def.name),
    openWorldHint: OPEN_WORLD_TOOLS.has(def.name),
  };
}

export type ServicePolicy = "member_read" | "project" | "public_site";

// Never reachable with an API key, whatever the key's owner can do: mail, signing, money, personal notes.
export const KEY_EXCLUDED_TOOLS = new Set<string>([
  "comment_on_mail_thread",
  "create_card_statement_upload",
  "create_expense_receipt_upload",
  "decide_expense",
  "draft_mail",
  "get_expense",
  "get_mail_thread",
  "import_card_statement",
  "label_mail_thread",
  "list_card_charges",
  "list_expense_cards",
  "list_expense_categories",
  "list_expenses",
  "list_mail_inboxes",
  "list_mail_labels",
  "list_personal_notes",
  "manage_expense",
  "manage_expense_card",
  "manage_expense_category",
  "manage_personal_note",
  "search_mail",
  "sign_document",
]);

const MEMBER_READ_TOOLS = [
  "find_similar_gallery_posts",
  "get_collab_version",
  "get_content_blocks",
  "get_form",
  "get_gallery_post",
  "get_meeting",
  "get_meeting_attendance",
  "get_meeting_transcript",
  "get_member_profile",
  "get_project",
  "get_project_file",
  "get_resources_page",
  "get_room_schedule",
  "get_sharing",
  "get_slide_deck",
  "get_task",
  "list_blog_posts",
  "list_board_tasks",
  "list_collab_versions",
  "list_comments",
  "list_doc_tags",
  "list_document_sharing",
  "list_epics",
  "list_events",
  "list_forms",
  "list_gallery_albums",
  "list_gallery_posts",
  "list_groups",
  "list_lab_documents",
  "list_members",
  "list_page_templates",
  "list_project_files",
  "list_project_pages",
  "list_projects",
  "list_resources_pages",
  "list_rooms",
  "list_scheduled_meetings",
  "list_sprints",
  "list_terms",
  "outline_content",
  "read_blog_post",
  "read_help",
  "read_page",
  "search",
  "whoami",
] as const;

const PROJECT_KEY_TOOLS = [
  "create_project_file_upload",
  "finalize_project_file_upload",
  "list_archived_tasks",
  "manage_comment",
  "manage_project_file",
  "manage_story",
  "manage_task",
  "upload_project_file",
] as const;

// One explicit allowlist per service-account policy. `public_site` reaches /api/v1/public/* only.
export const SERVICE_POLICY_TOOLS: Record<ServicePolicy, ReadonlySet<string>> = {
  member_read: new Set<string>(MEMBER_READ_TOOLS),
  project: new Set<string>([...MEMBER_READ_TOOLS, ...PROJECT_KEY_TOOLS]),
  public_site: new Set<string>(),
};

export function keyAllowsTool(toolName: string, servicePolicy: ServicePolicy | null | undefined): boolean {
  if (Object.hasOwn(TOOL_AUDIENCE, toolName) || KEY_EXCLUDED_TOOLS.has(toolName)) return false;
  return servicePolicy ? SERVICE_POLICY_TOOLS[servicePolicy].has(toolName) : true;
}
