import { useEffect, useId, useRef, useState } from "react";
import { useFetcher } from "react-router";
import { Modal, ModalFooter, ModalHeader } from "~/components/Modal";
import { Select } from "~/components/ui/floating";
import { useToast } from "~/components/ui/toast";
import { modalCardClass, useOsChrome } from "~/components/os-chrome";
import type { FormAssignment } from "../lib/form-assignments";

type AssignResult = { ok: true; formName: string; week: number; recipients: number } | { ok: false; error: string };

export function AssignFormModal({
  open,
  onClose,
  termId,
  forms,
  weeks,
  defaultWeek,
  pairCount,
  assignments,
}: {
  open: boolean;
  onClose: () => void;
  termId: string;
  forms: { id: string; name: string }[];
  weeks: number[];
  defaultWeek: number | null;
  pairCount: number;
  assignments: FormAssignment[];
}) {
  const titleId = useId();
  const fetcher = useFetcher<AssignResult>();
  const toast = useToast();
  const { fieldLabel, formTrigger } = useOsChrome();
  const [formId, setFormId] = useState("");
  const [week, setWeek] = useState(String(defaultWeek ?? weeks[0] ?? 1));
  const busy = fetcher.state !== "idle";
  const duplicate = assignments.some((a) => a.form.id === formId && a.week === Number(week));
  const canSubmit = Boolean(formId) && pairCount > 0 && !duplicate && !busy;

  const handled = useRef<AssignResult | undefined>(undefined);
  useEffect(() => {
    const d = fetcher.data;
    if (!d || handled.current === d) return;
    handled.current = d;
    if (d.ok) {
      toast.success(`${d.formName} assigned for week ${d.week} to ${d.recipients} ${d.recipients === 1 ? "pair" : "pairs"}.`);
      onClose();
    } else {
      toast.error(d.error);
    }
  }, [fetcher.data, toast, onClose]);

  return (
    <Modal open={open} onClose={onClose} labelledBy={titleId} containerClassName={modalCardClass("max-w-md")}>
      <ModalHeader
        titleId={titleId}
        title="Assign form"
        subtitle="Mentors and mentees each fill it in. Progress shows on the week."
        onClose={onClose}
      />
      <div className="flex flex-col gap-4">
        <label className={fieldLabel}>
          Form
          <Select
            ariaLabel="Form"
            value={formId}
            onChange={setFormId}
            options={[{ value: "", label: "Choose a form" }, ...forms.map((f) => ({ value: f.id, label: f.name }))]}
            buttonClassName={formTrigger}
          />
        </label>
        <label className={fieldLabel}>
          Week
          <Select
            ariaLabel="Week"
            value={week}
            onChange={setWeek}
            options={weeks.map((w) => ({ value: String(w), label: `Week ${w}` }))}
            buttonClassName={formTrigger}
          />
        </label>
        <div className={fieldLabel}>
          Recipients
          <p className="text-sm text-foreground">
            All mentorship pairs
            <span className="text-os-grey">
              {" "}
              · {pairCount} {pairCount === 1 ? "pair" : "pairs"}
            </span>
          </p>
        </div>
        {duplicate && (
          <p role="status" className="text-sm text-os-grey">
            This form is already assigned for week {week}.
          </p>
        )}
      </div>
      <ModalFooter onCancel={onClose} cancelDisabled={busy}>
        <button
          type="button"
          className="os-btn-primary os-btn-primary--sm"
          disabled={!canSubmit}
          onClick={() => fetcher.submit({ intent: "assign-form", termId, formId, week }, { method: "post" })}
        >
          {busy ? "Assigning" : "Assign form"}
        </button>
      </ModalFooter>
    </Modal>
  );
}
