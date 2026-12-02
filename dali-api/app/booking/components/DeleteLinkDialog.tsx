import { useId, useState } from "react";
import { Modal, ModalFooter, ModalHeader } from "~/components/Modal";
import { Button } from "~/components/ui/Button";
import { Radio } from "~/components/ui/Radio";

export type DeleteChoice = { upcoming: "keep" | "cancel"; note: string | null };

export function DeleteLinkDialog({
  title,
  upcomingCount,
  onClose,
  onConfirm,
  onPause,
}: {
  title: string;
  upcomingCount: number;
  onClose: () => void;
  onConfirm: (choice: DeleteChoice) => Promise<void> | void;
  onPause?: () => void;
}) {
  const titleId = useId();
  const [upcoming, setUpcoming] = useState<"keep" | "cancel">("keep");
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const people = upcomingCount === 1 ? "1 person has an upcoming meeting" : `${upcomingCount} people have upcoming meetings`;

  async function confirm() {
    setBusy(true);
    try {
      await onConfirm({ upcoming, note: upcoming === "cancel" ? note.trim() || null : null });
    } finally {
      setBusy(false);
    }
  }

  return (
    <Modal open onClose={onClose} labelledBy={titleId} disableEscape={busy}>
      <ModalHeader titleId={titleId} title={`Delete ${title}?`} onClose={onClose} />
      <div className="flex flex-col gap-4">
        <p className="text-sm text-muted-foreground">
          The link stops working right away. {people} from it.
        </p>
        <div className="flex flex-col gap-2" role="radiogroup" aria-label="Upcoming meetings">
          <div className="rounded-lg border border-border p-3">
            <Radio
              name="upcoming"
              value="keep"
              checked={upcoming === "keep"}
              onChange={() => setUpcoming("keep")}
              label="Keep their meetings"
              description="They stay on both calendars. Guests can still cancel from their email."
            />
          </div>
          <div className="rounded-lg border border-border p-3">
            <Radio
              name="upcoming"
              value="cancel"
              checked={upcoming === "cancel"}
              onChange={() => setUpcoming("cancel")}
              label="Cancel them"
              description="Each guest gets a cancellation email, with a note from you if you add one."
            />
          </div>
          {upcoming === "cancel" && (
            <label className="os-field-group os-form">
              <span className="os-field-label">Note to guests (optional)</span>
              <textarea
                rows={3}
                maxLength={500}
                value={note}
                onChange={(e) => setNote(e.target.value)}
                className="w-full resize-y"
              />
            </label>
          )}
        </div>
        {onPause && (
          <p className="text-sm text-muted-foreground">
            <button type="button" onClick={onPause} className="font-semibold text-os-accent hover:underline">
              Pausing the link
            </button>{" "}
            instead stops new bookings and keeps the address.
          </p>
        )}
      </div>
      <ModalFooter onCancel={onClose} cancelDisabled={busy}>
        <Button variant="destructive" onClick={confirm} disabled={busy}>
          Delete link
        </Button>
      </ModalFooter>
    </Modal>
  );
}
