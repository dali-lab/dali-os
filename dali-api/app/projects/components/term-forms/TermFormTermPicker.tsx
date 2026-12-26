import { useNavigate, useSearchParams } from "react-router";
import { TermPicker } from "~/components/TermPicker";
import { pickerCount, termFormHref, type TermFormSlot, type TermFormStateName } from "~/projects/lib/term-forms-copy";

export type PickerData = {
  upcoming: { id: string; code: string } | null;
  collected: {
    term: { id: string; code: string };
    state: TermFormStateName;
    counts: { responded: number; expected: number | null; levelUp: { decided: number } | null };
  }[];
};

/** The terms this form has run in, with how many answered each time. */
export function TermFormTermPicker({ slot, selected, picker }: { slot: TermFormSlot; selected: { id: string; code: string } | null; picker: PickerData }) {
  const navigate = useNavigate();
  const view = useSearchParams()[0].get("view");
  return (
    <TermPicker
      terms={[
        ...(picker.upcoming ? [{ ...picker.upcoming, hint: "Not open" }] : []),
        ...picker.collected.map((c) => ({ ...c.term, hint: pickerCount(c.counts) })),
      ]}
      selected={selected?.id ?? ""}
      onChange={(termId) => navigate(termFormHref(slot, termId, view ? { view } : undefined))}
      includeAll={false}
    />
  );
}
