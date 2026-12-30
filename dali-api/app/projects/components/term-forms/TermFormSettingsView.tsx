import { termCodeLabel } from "~/lib/display";
import { useState, type ReactNode } from "react";
import { useOsChrome } from "~/components/os-chrome";
import { cn } from "~/lib/cn";
import { Button } from "~/components/ui/Button";
import { DateField } from "~/components/ui/DateField";
import { TimeField } from "~/components/ui/TimeField";
import { Select } from "~/components/ui/floating";
import { useDialog } from "~/components/ui/dialog";
import { useToast } from "~/components/ui/toast";
import { FormBindingRow } from "~/forms/components/FormBindingRow";
import type { BindableForm } from "~/forms/lib/form-picker";
import { postTermFormAction, TERM_FORMS_ACTION_URL } from "~/projects/lib/term-forms-client";
import { changeFormWarning, combineEastern, lockMissingNote, splitEastern, undoOpeningDescription, type TermFormSlot } from "~/projects/lib/term-forms-copy";
import type { TermFormBindingView, TermFormState } from "~/projects/lib/term-forms.server";

const GATE_OPTIONS = [
  { value: "", label: "Don't lock the app" },
  { value: "Group", label: "Everyone active this term" },
  { value: "Members", label: "Returning members (staffed this term)" },
  { value: "NewMembers", label: "New members (first term staffed)" },
  { value: "Mentors", label: "Mentors (staffed this term)" },
];

export type TermFormSettingsProps = {
  slot: TermFormSlot;
  slotLabel: string;
  term: { id: string; code: string };
  binding: TermFormBindingView;
  state: TermFormState;
  forms: BindableForm[];
  responded: number;
  missing: number | null;
  gateAudience: string | null;
  onUndone: () => void | Promise<void>;
  onChanged: () => void;
};

function Section({ title, hint, children }: { title: string; hint: string; children?: ReactNode }) {
  return (
    <section className="flex flex-col gap-2 py-5 first:pt-0 last:pb-0">
      <div>
        <h3 className="text-sm font-medium text-foreground">{title}</h3>
        <p className="text-sm text-muted-foreground">{hint}</p>
      </div>
      {children}
    </section>
  );
}

export function TermFormSettingsView(props: TermFormSettingsProps) {
  const { slot, slotLabel, term, binding, state, forms, responded, missing, onUndone, onChanged } = props;
  const os = useOsChrome();
  const toast = useToast();
  const { confirm } = useDialog();
  const termName = termCodeLabel(term.code);
  const fields = { slot, termId: term.id };

  const initialClose = splitEastern(binding.closesAt, "23:59");
  const [closeDate, setCloseDate] = useState(initialClose.date);
  const [closeTime, setCloseTime] = useState(initialClose.time);
  const closesAt = combineEastern(closeDate, closeTime);
  const closeChanged = (closesAt ?? null) !== (binding.closesAt ? new Date(binding.closesAt).toISOString() : null);
  const [gate, setGate] = useState(props.gateAudience ?? "");
  const [pending, setPending] = useState<"dates" | "lock" | "undo" | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function post(kind: "dates" | "lock" | "undo", fieldsIn: Record<string, string>, done: string) {
    setPending(kind);
    setError(null);
    const res = await postTermFormAction({ ...fields, ...fieldsIn });
    setPending(null);
    if (!res.ok) {
      setError(res.error);
      return false;
    }
    toast.success(done);
    onChanged();
    return true;
  }

  async function saveLock(value: string) {
    const previous = gate;
    setGate(value);
    const ok = await post("lock", { intent: "set-lock", gateAudience: value }, value ? "The app is locked until they respond." : "The app isn't locked.");
    if (!ok) setGate(previous);
  }

  async function undoOpening() {
    const ok = await confirm({
      title: `Undo opening ${slotLabel}?`,
      description: undoOpeningDescription(binding.formName),
      confirmLabel: "Undo",
      tone: "destructive",
    });
    if (!ok) return;
    if (await post("undo", { intent: "undo-open" }, `${slotLabel} isn't open for ${termName} anymore.`)) await onUndone();
  }

  const datesEditable = state === "open" || state === "scheduled";
  const missingNote = gate === "Group" ? lockMissingNote(missing) : null;

  return (
    <section aria-label={`${slotLabel} settings`} className={cn("max-w-reading rounded-os-card border border-border bg-card", os.panelPad)}>
      <div className="os-form flex flex-col divide-y divide-border">
        <section className="pb-5">
          <FormBindingRow
            title="Form"
            description={`What members fill out for ${termName}.`}
            binding={{ formId: binding.formId, published: binding.published, hasVersion: true }}
            forms={forms}
            action={TERM_FORMS_ACTION_URL}
            bindIntent="change-form"
            fields={fields}
            changeConfirm={
              responded > 0 ? { title: "Change the form?", description: changeFormWarning(responded, binding.formName) } : undefined
            }
            onSaved={onChanged}
          />
        </section>

        {datesEditable && (
          <Section title="Close date" hint="Eastern time. Leave empty to keep it open until Core closes it.">
            <div className="grid grid-cols-[1fr_auto_auto] gap-2">
              <DateField mode="date" value={closeDate} onChange={setCloseDate} ariaLabel="Close date" placeholder="Pick a date" />
              <TimeField value={closeTime} onChange={setCloseTime} ariaLabel="Close time" />
              <Button pending={pending === "dates"}
                variant="secondary"
                disabled={!closeChanged || pending !== null}
                onClick={() =>
                  void post("dates", { intent: "set-close-date", closesAt: closesAt ?? "" }, closesAt ? "Close date saved." : "Close date cleared.")
                }
              >
                Save
              </Button>
            </div>
          </Section>
        )}

        <Section
          title="Lock the app"
          hint="Members in this group go straight to the form and can't use anything else until they send it. Staff are never locked."
        >
          <Select
            value={gate}
            onChange={(v) => void saveLock(v)}
            ariaLabel={`Lock the app for ${slotLabel}`}
            options={GATE_OPTIONS}
            disabled={pending !== null}
            buttonClassName="w-full"
          />
          {missingNote && <p className="text-xs text-os-amber">{missingNote}</p>}
        </Section>

        <Section
          title="Undo opening"
          hint={
            responded > 0
              ? "Members have already responded. To stop collecting, close the form."
              : "Takes the form back to not open. Only while nobody has responded."
          }
        >
          <div>
            <Button
              variant="secondary"
              tone="danger"
              disabled={responded > 0 || pending !== null}
              onClick={() => void undoOpening()}
            >
              Undo opening
            </Button>
          </div>
        </Section>
      </div>
      {error && <p role="alert" className="mt-3 text-sm text-destructive">{error}</p>}
    </section>
  );
}
