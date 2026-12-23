// Registry of feature flags. Client-safe (pure data + types): the seed
// defaults and which flags exist live here; the DB row (FeatureFlag) is
// authoritative for the operator-edited targeting once it exists, edited in
// Admin → Feature Flags. This mirrors the ScheduledJob + JOBS registry
// contract (app/jobs/registry.ts): registry seeds, row wins, rows self-heal.
//
// Server-side evaluation (resolveFeatureFlags / isFeatureEnabled) lives in
// feature-flags.server.ts. The React context + useFeatureFlag hook that read
// the resolved map on the client live in app/components/FeatureFlags.tsx.

import type { UserRoles } from "~/lib/roles";

// Role flags that a flag may target. A subset of UserRoles keys — the boolean
// authority flags that make sense as an audience (excludes isLabMember, which
// is "everyone signed in"). Must be keys of UserRoles, since evaluateFlag reads
// them off the resolved roles object. The admin action constrains writes here.
export const ROLE_TARGETS = [
  "isCore",
  "isAdmin",
  "isDomainLead",
  "isInstructor",
  "isInterviewer",
  "isStaff",
  "hasAlumniView",
] as const satisfies readonly (keyof UserRoles)[];

export type RoleTarget = (typeof ROLE_TARGETS)[number];

export type FlagVariant = { value: string; label: string; description: string };

export type FeatureFlagDef = {
  key: string;
  label: string;
  description: string;
  // Seed values written when the row is first created (and used as the
  // resolved value while no row exists). Omitted => off; a rolled-out flag
  // sets both so a fresh environment (dev, a preview branch, CI) matches
  // production without anyone visiting Admin → Feature Flags.
  defaultEnabled?: boolean;
  defaultEveryone?: boolean;
  // Multi-value flags: the options an operator picks between, instead of the
  // flag meaning a bare on/off. Targeting is unchanged — the flag still has to
  // be enabled and match the user — it just resolves to the chosen option
  // rather than `true`. Untargeted users fall through to the caller's own
  // default (see resolveFlagVariant), NOT to defaultVariant.
  variants?: readonly FlagVariant[];
  // Which option a targeted user gets when the row hasn't named one.
  defaultVariant?: string;
};

export const FEATURE_FLAGS = [
  {
    key: "google-reconcile",
    label: "Google Calendar sync into meetings",
    description:
      "Every 15 minutes, and when a meeting opens, DALI reads each Google-backed meeting from Google Calendar and updates its time, cancelled and moved occurrences, title and guests to match. Only the whole-lab setting counts, because background jobs act for everyone. Turning it off stops new changes; the write log keeps the before and after of each one. Ships off.",
  },
  {
    key: "infra-dashboard",
    label: "Infrastructure dashboard",
    description:
      "Admin → System → Infrastructure: a cross-project console pulling Fly.io + Neon inventory and usage (with estimated dollar cost and links out to each provider's billing) into one place, with scale / limit / provision / cleanup actions. Also each project's Infrastructure page and Overview card, which any member can read, and the sync that gives staffed people access to the project's Neon databases. Reads and safe reversible actions are Core; provisioning, quotas, and destructive actions are Admin-only. Ships off.",
  },
  {
    key: "email-personal",
    label: "Email: personal DALI inbox",
    description:
      "Lets a member connect their own @dali.dartmouth.edu mailbox to the Email tab, next to project and shared inboxes. Only they can read it. Connecting requires agreeing to a risk notice first, and each agreement is recorded in the audit log. Turning this off hides connected personal inboxes without deleting the sign-in. Ships off.",
  },
  {
    key: "drive-spaces",
    label: "Drive spaces",
    description:
      "Reshapes Drive around spaces: a spaces column with Home, My Drive, Lab, Core, your projects and courses, Past and Trash, a Home page with your next meetings, recents and starred items, a Past page for ended projects and courses, a Who can see it column, and Copy to for read-only items. Access rules for ended projects and courses apply whether or not this is on. Ships off.",
  },
  {
    key: "pixel-lab-members",
    label: "Pixel lab for current members",
    description:
      "Opens the pixel lab game at /alumni/lab to current members, Core and Admin, with Pixel lab in the Community section of the sidebar. They build an avatar in the DALI store, walk the lab, talk to people, gesture and leave notes on boards. Tim's alumni profile quest stays alumni-only. Alumni always have the lab, whether or not this is on. Ships off.",
  },
  {
    key: "onboarding-journeys",
    label: "Onboarding journeys",
    description:
      "Self-paced onboarding at /journeys: per-domain journeys of modules on a prerequisite map, each with lesson pages, slides, an in-browser coding lab and a quiz, with progress saved per member. First-term members find Journeys pinned under Drive; everyone else finds it in the Lab area. Core, instructors and domain leads create journeys and share edit access per journey. Ships off.",
  },
  {
    key: "website-meeting-requests",
    label: "Website meeting requests",
    description:
      "Every request from the website's support plan finder (dali.dartmouth.edu/support-plans): dali.website calls api/v1/public/partner-meeting-requests and DALI OS emails partners@dali.dartmouth.edu with the details, with requests to meet marked in the subject. Turning this off makes that endpoint return 404; the website still files the request to its form. Only the whole-lab setting counts. Ships on.",
    defaultEnabled: true,
    defaultEveryone: true,
  },
  {
    key: "project-band-header",
    label: "Project band header",
    description:
      "Project pages show a band header: the emoji, title, partner and terms, roles and team on the left and the cover image on the right. Off keeps the current header. Ships off.",
  },
  {
    key: "project-overview",
    label: "Project overview",
    description:
      "The project Overview tab shows About with link chips, the current term's people, a Partner card and, for Core, the payroll chart string. Off keeps Project details as it is. Ships off.",
  },
  {
    key: "mcp-email",
    label: "Email over MCP",
    description:
      "AI assistants connected to DALI OS can search the project and shared inboxes a member can open in Email, read threads, apply labels, comment, and save drafts for the member to send. Personal inboxes are never included. Ships off.",
  },
  {
    key: "core-term-forms",
    label: "Core term forms",
    description:
      "Core gets a Term forms page that replaces Intent to Work, Project Bids and Level Up: each form shows which term it is for, whether it is open, who has responded and who is missing, with Open, Close, Reopen and Remind, plus Needs Core badges for term forms and Agreements. Members see the same open form in Paperwork. Ships off.",
  },
  {
    key: "meeting-notes-simple-filing",
    label: "Simple meeting note filing",
    description:
      "Creating a meeting asks one thing (a Meeting notes checkbox) and shows who can open the notes. Notes for meetings outside a project or Core go in General > Meetings and are private to the people invited unless the organizer picks Everyone in the lab. Moving a note of a repeating meeting offers to keep future notes in that notebook. Ships off.",
  },
  {
    key: "blocknote-ai",
    label: "New AI writing assistant",
    description:
      "In documents, Resources pages and stories, Ask AI and Edit with AI use BlockNote's assistant: the AI edits blocks in place, shows each change as a suggestion to accept or reject, and other editors don't see its changes until you accept. Off, the current assistant stays. Ships off.",
  },
  {
    key: "epic-story-management",
    label: "Epic and story management",
    description:
      "On project progress boards, members with edit access can create, rename, reorder, move, own and archive epics and stories from the timeline and list, use the Plan list, comment on epics, and bring over last term's unfinished epics. Standard project boards only. Ships off.",
  },
  {
    key: "progress-attention",
    label: "Progress attention",
    description:
      "On project progress boards, flags In progress and In review tasks that have gone quiet, repeat carry-overs, unassigned sprint tasks and epics that ran past their end. Adds a sprint check-in with one-click fixes, a Needs attention filter, nudges to the people on a stuck task, and a term-end clean-up that closes untouched Backlog tasks and archives finished epics. Standard project boards only. Ships off.",
  },
  {
    key: "slack-link-previews",
    label: "Slack link previews",
    description:
      "Posting a DALI OS link to a document, meeting, project or task in Slack shows a short preview, and documents the whole lab can open also show a picture of their text. Core meeting notes show the picture only in the channel set in Core settings, Slack. Personal notes, invite-only meetings and limited folders get no preview. Needs the Slack app setup in app/slack/README.md. Ships off.",
  },
] as const satisfies readonly FeatureFlagDef[];

export type FeatureFlagKey = (typeof FEATURE_FLAGS)[number]["key"];

export type FeatureFlagMap = Record<FeatureFlagKey, boolean>;

export function isFeatureFlagKey(value: string): value is FeatureFlagKey {
  return FEATURE_FLAGS.some((f) => f.key === value);
}

// The evaluable shape of a flag — either a DB FeatureFlag row or a registry
// default synthesized for a flag with no row yet.
export type FlagConfig = {
  enabled: boolean;
  everyone: boolean;
  roles: string[];
  userIds: string[];
  /** Multi-value flags only; null = the registry's defaultVariant. */
  variant?: string | null;
};

// A flag is on for a user iff the master switch is set AND any targeting rule
// matches: everyone, an explicit allowlist entry, or a held role. Pure (no DB)
// so it lives in the client-safe module and can be unit-tested directly.
export function evaluateFlag(
  config: FlagConfig,
  userId: string,
  roles: UserRoles,
): boolean {
  if (!config.enabled) return false;
  if (config.everyone) return true;
  if (config.userIds.includes(userId)) return true;
  return config.roles.some((k) => k in roles && roles[k as keyof UserRoles]);
}

// The option a multi-value flag resolves to for one user, or null when the
// flag doesn't target them — callers decide what "not targeted" means, since
// the sensible fallback differs per feature.
export function evaluateVariant(
  def: FeatureFlagDef,
  config: FlagConfig,
  userId: string,
  roles: UserRoles,
): string | null {
  if (!evaluateFlag(config, userId, roles)) return null;
  const chosen = config.variant ?? def.defaultVariant ?? null;
  // A row naming an option that has since left the registry shouldn't strand
  // the user on a surface that no longer exists.
  if (chosen && def.variants?.some((v) => v.value === chosen)) return chosen;
  return def.defaultVariant ?? null;
}
