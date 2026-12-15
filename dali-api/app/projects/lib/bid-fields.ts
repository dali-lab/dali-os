export type BidField = { label: string; value: string };

export type BidFieldGroup = { title: string | null; fields: BidField[] };

const CHOICE_LABEL = /^(choice \d+):\s*(.+)$/i;

/** Answers labelled "Choice 1: Project", "Choice 1: Domain" ... become one group per choice; anything else stays a loose answer. */
export function groupBidFields(fields: readonly BidField[]): BidFieldGroup[] {
  const groups: BidFieldGroup[] = [];
  for (const f of fields) {
    const match = CHOICE_LABEL.exec(f.label);
    if (!match) {
      groups.push({ title: null, fields: [f] });
      continue;
    }
    const title = match[1].replace(/^./, (c) => c.toUpperCase());
    const last = groups[groups.length - 1];
    const field = { label: match[2].replace(/\s*\(optional\)\s*$/i, ""), value: f.value };
    if (last?.title === title) last.fields.push(field);
    else groups.push({ title, fields: [field] });
  }
  return groups;
}
