import type { Question } from "~/types";
import { Modal, ModalHeader } from "~/components/Modal";
import { MemberFormCard, MemberFormFillView } from "~/forms/components/MemberFormFillView";
import { modalCardClass } from "~/components/os-chrome";

export interface FormPreviewModalProps {
  formId: string;
  formName: string;
  iconEmoji?: string | null;
  description?: unknown;
  confirmationMessage?: unknown;
  questions: Question[];
  prefill?: Record<string, string>;
  onClose: () => void;
}

export function FormPreviewModal({
  formId,
  formName,
  iconEmoji,
  description,
  confirmationMessage,
  questions,
  prefill,
  onClose,
}: FormPreviewModalProps) {
  const headingId = "form-preview-heading";

  return (
    <Modal
      open
      onClose={onClose}
      isDirty={false}
      labelledBy={headingId}
      containerClassName={modalCardClass("large", "max-h-[90vh]")}
    >
      <ModalHeader
        titleId={headingId}
        title="Preview"
        subtitle="What people see once this is published."
        onClose={onClose}
        closeLabel="Close preview"
      />

      <div className="p-4 sm:p-8">
        {questions.length === 0 ? (
          <p className="text-sm text-muted-foreground">No questions yet.</p>
        ) : (
          <MemberFormCard flush>
            <MemberFormFillView
              preview
              tileSeed={formId}
              data={{
                name: formName,
                iconEmoji,
                description,
                confirmationMessage,
                questions,
                prefill,
                versionId: "",
                versionUpdatedAt: "",
                token: "",
              }}
            />
          </MemberFormCard>
        )}
      </div>
    </Modal>
  );
}
