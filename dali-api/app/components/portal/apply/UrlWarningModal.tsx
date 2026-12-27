import { Modal, ModalFooter, ModalHeader } from "~/components/Modal";
import { Notice } from "~/components/ui/Notice";
import { Button } from "~/components/ui/Button";
import type { DomainShape } from "~/hiring/lib/apply-sections";
import type { Question } from "~/types";

export type UrlWarningModalProps = {
  open: boolean;
  onFix: () => void;
  onSubmitAnyway: () => void;
  submitting: boolean;
  urlWarnings: Record<string, string>;
  formQuestions: Question[];
  domains: DomainShape[];
};

export function UrlWarningModal({ open, onFix, onSubmitAnyway, submitting, urlWarnings, formQuestions, domains }: UrlWarningModalProps) {
  return (
    <Modal
      open={open}
      onClose={onFix}
      labelledBy="url-warning-modal-title"
    >
      <ModalHeader
        titleId="url-warning-modal-title"
        title="Some links may not open"
        subtitle="Reviewers may not be able to see these. Check that each one is shared, or submit anyway."
        onClose={onFix}
      />
      <ul className="space-y-2">
        {Object.entries(urlWarnings).map(([key, message]) => {
          const allQuestions = [
            ...formQuestions,
            ...domains.flatMap((d: DomainShape) =>
              d.challenges.flatMap(c => c.questions),
            ),
          ];
          const q = allQuestions.find(q => q.key === key);
          return (
            <li key={key}>
              <Notice tone="warning">
                <span className="font-semibold">{q?.data.label ?? key}:</span> {message}
              </Notice>
            </li>
          );
        })}
      </ul>
      <ModalFooter keepsWork cancelLabel="Go back and fix" onCancel={onFix}>
        <Button type="button" onClick={onSubmitAnyway} disabled={submitting}>
          Submit anyway
        </Button>
      </ModalFooter>
    </Modal>
  );
}
