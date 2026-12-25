import { Eye, X } from "lucide-react";
import type { Question } from "~/types";
import { Modal } from "~/components/Modal";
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
      <div className="sticky top-0 z-10 flex items-center justify-between gap-3 bg-os-accent text-os-on-accent px-5 py-3 rounded-t-xl">
        <div id={headingId} className="flex items-center gap-2 text-sm font-medium">
          <Eye className="size-icon flex-shrink-0" />
          Preview of what respondents will see once published
        </div>
        <button
          type="button"
          onClick={onClose}
          aria-label="Close preview"
          className="text-background/80 hover:text-background rounded-md p-1 hover:bg-background/10 flex-shrink-0"
        >
          <X className="size-icon" />
        </button>
      </div>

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
