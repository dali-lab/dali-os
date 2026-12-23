import { useId, useState, type ReactElement } from "react";
import { Popover } from "~/components/ui/floating";
import { Segmented } from "~/components/ui/Segmented";
import { TextArea } from "~/components/ui/TextArea";
import { TimeField } from "~/components/ui/TimeField";
import { Button } from "~/components/ui/Button";
import { ABSENCE_NOTE_MAX } from "~/components/AbsenceNoteButton";
import { arrivalIso, clockValue, deadlineLine, defaultArrival, shortName } from "./attendance-copy";

export type ChangeTo = "here" | "here-late" | "excused";

export type ChangeSubmit = {
  status: "Here" | "Excused";
  late: boolean;
  arrivedAt: string | null;
  reason: string;
};

const OPTIONS: { value: ChangeTo; label: string }[] = [
  { value: "here", label: "Here" },
  { value: "here-late", label: "Here, late" },
  { value: "excused", label: "Excused" },
];

export function ChangeForm({
  name,
  startIso,
  endIso,
  deadlineIso,
  initial = "here",
  onSave,
  onCancel,
}: {
  name: string;
  startIso: string;
  endIso: string;
  /** Shown as "You can change this until …"; omit once only Core can change it. */
  deadlineIso: string | null;
  initial?: ChangeTo;
  onSave: (change: ChangeSubmit) => Promise<boolean>;
  onCancel: () => void;
}) {
  const id = useId();
  const [to, setTo] = useState<ChangeTo>(initial);
  const [arrival, setArrival] = useState(() => clockValue(defaultArrival(startIso, endIso)));
  const [reason, setReason] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function save() {
    const trimmed = reason.trim();
    if (!trimmed) {
      setError("Add a reason.");
      return;
    }
    const arrivedAt = to === "here-late" ? arrivalIso(startIso, arrival) : null;
    if (to === "here-late" && !arrivedAt) {
      setError("Pick an arrival time.");
      return;
    }
    setSaving(true);
    const ok = await onSave({
      status: to === "excused" ? "Excused" : "Here",
      late: to === "here-late",
      arrivedAt,
      reason: trimmed,
    });
    setSaving(false);
    if (ok) onCancel();
  }

  return (
    <div className="flex w-[300px] flex-col gap-3 p-3" data-testid="change-form">
      <p className="text-sm font-semibold text-foreground">Change {shortName(name)}</p>
      <Segmented ariaLabel="New status" value={to} onChange={setTo} options={OPTIONS} fullWidth />
      {to === "here-late" && (
        <div className="flex flex-col gap-1">
          <span className="text-xs text-os-grey">Arrived at</span>
          <TimeField value={arrival} onChange={setArrival} ariaLabel="Arrived at" step={5} />
        </div>
      )}
      <label className="flex flex-col gap-1" htmlFor={`${id}-reason`}>
        <span className="text-xs text-os-grey">Reason</span>
        <TextArea
          id={`${id}-reason`}
          rows={2}
          autosize
          maxLength={ABSENCE_NOTE_MAX}
          value={reason}
          invalid={error !== null && !reason.trim()}
          onChange={(e) => {
            setReason(e.target.value);
            setError(null);
          }}
        />
      </label>
      {error && <p className="text-xs text-destructive">{error}</p>}
      {deadlineIso && <p className="text-xs text-os-muted">{deadlineLine(deadlineIso)}</p>}
      <div className="flex justify-end gap-2">
        <Button variant="secondary" size="sm" onClick={onCancel} disabled={saving}>
          Cancel
        </Button>
        <Button size="sm" onClick={() => void save()} disabled={saving}>
          Save
        </Button>
      </div>
    </div>
  );
}

/** "Change" for a row after the fact (I3, M1): Here, Here, late or Excused with a required reason. */
export function ChangePopover({
  trigger,
  ...form
}: {
  trigger: ReactElement;
  name: string;
  startIso: string;
  endIso: string;
  deadlineIso: string | null;
  initial?: ChangeTo;
  onSave: (change: ChangeSubmit) => Promise<boolean>;
}) {
  return (
    <Popover trigger={trigger} align="right" ariaLabel={`Change ${form.name}`}>
      {(close) => <ChangeForm {...form} onCancel={close} />}
    </Popover>
  );
}
