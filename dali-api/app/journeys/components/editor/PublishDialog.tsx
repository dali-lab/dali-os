import { useId } from "react";
import { CheckCircle2, Users } from "lucide-react";
import { Modal, ModalFooter, ModalHeader } from "~/components/Modal";
import { modalCardClass } from "~/components/os-chrome";
import { Button } from "~/components/ui/Button";
import { Notice } from "~/components/ui/Notice";
import { journeyTitle } from "~/journeys/lib/journey";
import type { DraftChanges } from "~/journeys/lib/journey-diff";
import type { JourneyIssue } from "~/journeys/lib/journey-validation";
import type { Journey } from "~/journeys/lib/types";

const people = (n: number) => (n === 1 ? "1 person" : `${n} people`);

function ChangeRow({ word, items }: { word: string; items: string[] }) {
  if (items.length === 0) return null;
  return (
    <div className="grid grid-cols-[5rem_minmax(0,1fr)] gap-3 border-b border-border py-2.5 text-sm last:border-b-0">
      <dt className="text-muted-foreground">{word}</dt>
      <dd className="text-foreground">{items.join(", ")}</dd>
    </div>
  );
}

/** The last look before a journey, or the changes to a live one, reach learners. */
export function PublishDialog({
  journey,
  changes,
  learners,
  issues,
  publishing,
  onPublish,
  onOpenModule,
  onClose,
}: {
  journey: Journey;
  /** Null when the journey isn't live yet. */
  changes: DraftChanges | null;
  learners: number;
  issues: JourneyIssue[];
  publishing: boolean;
  onPublish: () => void;
  onOpenModule: (moduleId: string) => void;
  onClose: () => void;
}) {
  const titleId = useId();
  const label = changes ? "Publish changes" : "Publish";
  return (
    <Modal open onClose={onClose} labelledBy={titleId} containerClassName={modalCardClass("medium")}>
      <ModalHeader titleId={titleId} title={changes ? "Publish changes?" : `Publish ${journeyTitle(journey)}?`} onClose={onClose} />
      {changes && (
        <dl>
          <ChangeRow word="Added" items={changes.added.map((m) => m.title)} />
          <ChangeRow word="Edited" items={changes.edited.map((m) => m.title)} />
          <ChangeRow word="Removed" items={changes.removed.map((m) => m.title)} />
          <ChangeRow word="Journey" items={changes.other} />
        </dl>
      )}
      <p className="mt-3 flex items-start gap-2.5 text-sm leading-6 text-muted-foreground">
        <Users className="mt-1 size-icon shrink-0" aria-hidden />
        <span>
          {learners === 0
            ? "Learners can start it as soon as it's published."
            : `${people(learners)} already started. They keep the version they're on, with their progress and work, and are offered the new one.`}
        </span>
      </p>
      {issues.length === 0 ? (
        <p className="mt-3 flex items-center gap-2.5 text-sm text-foreground">
          <CheckCircle2 className="size-icon shrink-0 text-os-green" aria-hidden />
          No issues. Ready to publish.
        </p>
      ) : (
        <Notice tone="warning" className="mt-4">
          <p className="font-semibold">{issues.length === 1 ? "1 thing to fix first" : `${issues.length} things to fix first`}</p>
          <ul className="mt-1 space-y-0.5">
            {issues.map((issue) => (
              <li key={`${issue.moduleId}-${issue.message}`}>
                {issue.moduleId ? (
                  <button type="button" onClick={() => onOpenModule(issue.moduleId!)} className="text-left underline-offset-2 hover:underline">
                    {issue.message}
                  </button>
                ) : (
                  issue.message
                )}
              </li>
            ))}
          </ul>
        </Notice>
      )}
      <ModalFooter onCancel={onClose} keepsWork cancelLabel="Keep editing" className="mt-6">
        <Button onClick={onPublish} pending={publishing} disabledReason={issues.length > 0 && "Fix the listed issues first"}>
          {label}
        </Button>
      </ModalFooter>
    </Modal>
  );
}
