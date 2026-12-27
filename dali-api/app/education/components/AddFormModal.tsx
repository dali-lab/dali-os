import { useId, type ReactNode } from "react";
import { Modal, ModalHeader, ModalCancel } from "~/components/Modal";
import { modalCardClass } from "~/components/os-chrome";
import { Button } from "~/components/ui/Button";
import { Notice } from "~/components/ui/Notice";
import { useCloseOnSave } from "./manage/use-close-on-save";

type AddFormProps = {
  onClose: () => void;
  /** Action intent posted with the form. */
  intent: string;
  submitLabel: string;
  children: ReactNode;
  /** Extra hidden inputs, e.g. studentEditable on a shared doc. */
  hiddenFields?: Record<string, string>;
};

export function AddFormModal({ open, title, subtitle, ...form }: AddFormProps & { open: boolean; title: string; subtitle?: string }) {
  const titleId = useId();
  return (
    <Modal open={open} onClose={form.onClose} labelledBy={titleId} containerClassName={modalCardClass("medium")}>
      <ModalHeader titleId={titleId} title={title} subtitle={subtitle} onClose={form.onClose} />
      <AddForm {...form} />
    </Modal>
  );
}

function AddForm({ onClose, intent, submitLabel, children, hiddenFields }: AddFormProps) {
  const { Form, pending, error } = useCloseOnSave(onClose);
  return (
    <Form method="post" className="os-form flex flex-col gap-4">
      <input type="hidden" name="intent" value={intent} />
      {Object.entries(hiddenFields ?? {}).map(([name, value]) => (
        <input key={name} type="hidden" name={name} value={value} />
      ))}
      {children}
      {error && <Notice tone="danger">{error}</Notice>}
      <div className="flex items-center justify-end gap-2 pt-2">
        <ModalCancel onCancel={onClose} />
        <Button type="submit" pending={pending}>
          {submitLabel}
        </Button>
      </div>
    </Form>
  );
}
