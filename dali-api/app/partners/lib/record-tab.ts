// The modal's "view all" links say activity; on the full page that feed is
// Overview, which an unknown tab falls back to.
export const RECORD_TABS = ["overview", "evaluation", "meetings", "details", "sow", "email"] as const;

export type RecordTab = (typeof RECORD_TABS)[number];
