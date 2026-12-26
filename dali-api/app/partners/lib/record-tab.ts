import { Calendar, ClipboardList, FileText, Info, LayoutGrid, Mail } from "lucide-react";

/** An application's tabs, in the same order on its page and in its pop-up. */
export const APPLICATION_TABS = [
  { key: "overview", label: "Overview", icon: LayoutGrid },
  { key: "evaluation", label: "Evaluation", icon: ClipboardList },
  { key: "meetings", label: "Meetings", icon: Calendar },
  { key: "details", label: "Details", icon: Info },
  { key: "sow", label: "Statement of work", icon: FileText },
  { key: "email", label: "Email", icon: Mail },
] as const;

export type RecordTab = (typeof APPLICATION_TABS)[number]["key"];

export const RECORD_TABS: readonly RecordTab[] = APPLICATION_TABS.map((t) => t.key);
