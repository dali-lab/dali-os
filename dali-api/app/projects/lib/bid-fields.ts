import type { AnswerFileLink } from "~/forms/components/AnswerValue";

export type BidField = {
  label: string;
  value: string;
  group?: string;
  files?: AnswerFileLink[];
  kind?: "url" | "skills";
};

export type ProjectAnswers = {
  title: string;
  rank: number | null;
  projectName: string | null;
  fields: BidField[];
};

export type SplitBid = { general: BidField[]; projects: ProjectAnswers[] };

const CHOICE_LABEL = /^(choice \d+):\s*(.+)$/i;
const PREF_LABEL = /^(?:project\s+)?(?:pref(?:erence)?|choice)\s*#?\s*(\d+)$/i;

const tidyLabel = (label: string) => label.replace(/\s*\(optional\)\s*$/i, "");
const capitalize = (s: string) => s.replace(/^./, (c) => c.toUpperCase());
const rankOf = (title: string) => {
  const m = /(\d+)/.exec(title);
  return m ? Number(m[1]) : null;
};

/**
 * Splits a bid's answers into the ones about a ranked project and the rest.
 * A project's answers are a ranked choice block, labels like "Choice 1: Why",
 * or a "Project Pref #1" answer followed by questions the form repeats for each pref.
 */
export function splitBidFields(fields: readonly BidField[], projectNames: readonly string[]): SplitBid {
  const known = new Set(projectNames.map((n) => n.trim().toLowerCase()));
  const labelCounts = new Map<string, number>();
  for (const f of fields) labelCounts.set(f.label, (labelCounts.get(f.label) ?? 0) + 1);

  const general: BidField[] = [];
  const projects: ProjectAnswers[] = [];
  let open: { group: ProjectAnswers; key: string } | null = null;

  for (const f of fields) {
    const pref = PREF_LABEL.exec(f.label.trim());
    if (pref) {
      const group = { title: f.label.trim(), rank: Number(pref[1]), projectName: f.value.trim() || null, fields: [] };
      projects.push(group);
      open = { group, key: "pref" };
      continue;
    }

    const choice = CHOICE_LABEL.exec(f.label);
    const blockTitle = f.group ?? (choice ? capitalize(choice[1]) : null);
    if (blockTitle) {
      if (open?.key !== `block:${blockTitle}`) {
        const group = { title: blockTitle, rank: rankOf(blockTitle), projectName: null, fields: [] };
        projects.push(group);
        open = { group, key: `block:${blockTitle}` };
      }
      if (!open.group.projectName && known.has(f.value.trim().toLowerCase())) {
        open.group.projectName = f.value.trim();
        continue;
      }
      open.group.fields.push({ ...f, label: tidyLabel(choice ? choice[2] : f.label) });
      continue;
    }

    if (open?.key === "pref" && (labelCounts.get(f.label) ?? 0) > 1) {
      open.group.fields.push(f);
      continue;
    }
    open = null;
    general.push(f);
  }
  return { general, projects };
}
