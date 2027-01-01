import { ClipboardCheck } from "lucide-react";
import { FilterBar, choiceFilter, filterCountText } from "~/components/FilterBar";
import { useState } from "react";
import { Modal, ModalHeader, ModalCancel } from "~/components/Modal";
import { modalCardClass } from "~/components/os-chrome";
import { Button } from "~/components/ui/Button";
import { MultiSelect } from "~/components/ui/floating";
import { useToast } from "~/components/ui/toast";
import {
  INTENT_ANSWER_LABEL,
  INTENT_FILTER_LABEL,
  INTENT_FILTERS,
  matchesIntentFilter,
  type IntentAnswer,
  type IntentFilter,
} from "~/projects/lib/bid-intent";
import { formPickerOptions, type BindableForm } from "~/forms/lib/form-picker";
import { postTermFormAction } from "~/projects/lib/term-forms-client";

type Person = { userId: string; name: string; intent?: IntentAnswer };

export function filterByIntent<P extends Person>(people: P[], group: IntentFilter): P[] {
  return people.filter((p) => matchesIntentFilter(p.intent ?? "none", group));
}

export function IntentGroupBar({
  people,
  value,
  onChange,
}: {
  people: Person[];
  value: IntentFilter;
  onChange: (next: IntentFilter) => void;
}) {
  return (
    <FilterBar
      columns={[
        choiceFilter({
          key: "intent",
          label: "Intent",
          icon: ClipboardCheck,
          value: value === "all" ? null : value,
          options: INTENT_FILTERS.filter((f) => f !== "all").map((f) => ({
            value: f,
            label: INTENT_FILTER_LABEL[f],
            count: filterByIntent(people, f).length,
          })),
          onChange: (next) => onChange(next ?? "all"),
        }),
      ]}
      count={filterCountText(filterByIntent(people, value).length, people.length, ["person", "people"])}
    />
  );
}

export function emptyIntentGroup(group: IntentFilter): string {
  if (group === "yes") return "Everyone who said yes has bid.";
  if (group === "unsure") return "Everyone who's unsure has bid.";
  if (group === "none") return "Everyone without an intent response has bid.";
  return "Everyone has responded.";
}

/** One line under the list: people who bid without saying yes to the term. */
export function OddBidders({ people }: { people: Person[] }) {
  if (people.length === 0) return null;
  const n = people.length;
  return (
    <p className="text-sm text-muted-foreground">
      {n} {n === 1 ? "person" : "people"} bid without saying yes:{" "}
      {people.map((p, i) => (
        <span key={p.userId}>
          <span className="text-foreground">{p.name}</span> ({INTENT_ANSWER_LABEL[p.intent ?? "none"].toLowerCase()})
          {i < n - 1 ? ", " : ""}
        </span>
      ))}
    </p>
  );
}

const OTHER_TITLE = "term-form-other-bid-forms-title";

export function OtherBidFormsDialog({
  termId,
  current,
  options,
  onClose,
  onDone,
}: {
  termId: string;
  current: string[];
  options: BindableForm[];
  onClose: () => void;
  onDone: () => void;
}) {
  const toast = useToast();
  const [values, setValues] = useState<string[]>(current);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function save() {
    setPending(true);
    setError(null);
    const res = await postTermFormAction({ intent: "other-bid-forms", slot: "project-bids", termId, formId: values });
    setPending(false);
    if (!res.ok) {
      setError(res.error);
      return;
    }
    toast.success(values.length ? "Those forms now count as bids." : "Only this term's bid form counts now.");
    onDone();
  }

  return (
    <Modal open onClose={onClose} labelledBy={OTHER_TITLE} disableEscape={pending} containerClassName={modalCardClass("medium")}>
      <ModalHeader
        titleId={OTHER_TITLE}
        title="Other bid forms"
        subtitle="Responses to these forms count as a bid for this term, so those people aren't listed as missing."
        onClose={onClose}
      />
      <MultiSelect
        values={values}
        onChange={setValues}
        ariaLabel="Other bid forms"
        placeholder="No other forms"
        searchable
        searchPlaceholder="Search forms"
        noMatchesLabel="No forms match"
        options={formPickerOptions(options)}
      />
      {error && <p className="mt-2 text-sm text-destructive">{error}</p>}
      <div className="mt-6 flex items-center justify-end gap-2">
        <ModalCancel onCancel={onClose} disabled={pending} />
        <Button onClick={() => void save()} pending={pending}>
          Save
        </Button>
      </div>
    </Modal>
  );
}
