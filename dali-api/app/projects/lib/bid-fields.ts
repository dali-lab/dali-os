import type { AnswerFileLink } from "~/forms/components/AnswerValue";

export type BidField = {
  label: string;
  value: string;
  group?: string;
  files?: AnswerFileLink[];
  kind?: "url" | "skills";
};

export type BidFieldGroup = { title: string | null; fields: BidField[] };

const CHOICE_LABEL = /^(choice \d+):\s*(.+)$/i;

const tidyLabel = (label: string) => label.replace(/\s*\(optional\)\s*$/i, "");

/** Answers in a ranked choice block of the form share one group; without blocks, labels like "Choice 1: Project" are grouped by that text. Anything else stays a loose answer. */
export function groupBidFields(fields: readonly BidField[]): BidFieldGroup[] {
  const groups: BidFieldGroup[] = [];
  for (const f of fields) {
    const match = CHOICE_LABEL.exec(f.label);
    const title = f.group ?? (match ? match[1].replace(/^./, (c) => c.toUpperCase()) : null);
    if (!title) {
      groups.push({ title: null, fields: [f] });
      continue;
    }
    const last = groups[groups.length - 1];
    const field = { ...f, label: tidyLabel(match ? match[2] : f.label) };
    if (last?.title === title) last.fields.push(field);
    else groups.push({ title, fields: [field] });
  }
  return groups;
}
