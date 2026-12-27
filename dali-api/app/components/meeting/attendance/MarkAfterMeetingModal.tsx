import { useId, useState } from "react";
import { Modal, ModalFooter, ModalHeader } from "~/components/Modal";
import { Segmented } from "~/components/ui/Segmented";
import { TimeField } from "~/components/ui/TimeField";
import { Button } from "~/components/ui/Button";
import { arrivalIso, clockValue, defaultArrival, formatClock, shortName } from "./attendance-copy";

export type AfterMeetingAnswer = { late: boolean; arrivedAt: string | null };

/** After the end there is no default: the marker says on time or late, and late asks when they arrived. */
export function MarkAfterMeetingModal({
  name,
  meetingTitle,
  startIso,
  endIso,
  initialLate,
  onSubmit,
  onClose,
}: {
  name: string;
  meetingTitle: string;
  startIso: string;
  endIso: string;
  /** Picked from "Here, late" in the menu; otherwise nothing is picked yet. */
  initialLate?: boolean;
  onSubmit: (answer: AfterMeetingAnswer) => void;
  onClose: () => void;
}) {
  const titleId = useId();
  const [when, setWhen] = useState<"" | "on-time" | "late">(
    initialLate === undefined ? "" : initialLate ? "late" : "on-time",
  );
  const [arrival, setArrival] = useState(() => clockValue(defaultArrival(startIso, endIso)));
  const arrivedAt = when === "late" ? arrivalIso(startIso, arrival) : null;
  const ready = when === "on-time" || (when === "late" && arrivedAt !== null);

  return (
    <Modal open onClose={onClose} labelledBy={titleId}>
      <ModalHeader
        titleId={titleId}
        title={`Mark ${shortName(name)} here`}
        subtitle={`${meetingTitle} ended at ${formatClock(endIso)}. Did they arrive on time?`}
        onClose={onClose}
      />
      <div className="flex flex-col gap-4">
        <Segmented
          ariaLabel="Arrival"
          fullWidth
          value={when}
          onChange={setWhen}
          options={[
            { value: "on-time", label: "On time" },
            { value: "late", label: "Late" },
          ]}
        />
        {when === "late" && (
          <div className="flex max-w-[200px] flex-col gap-1">
            <span className="text-xs text-muted-foreground">Arrived at</span>
            <TimeField value={arrival} onChange={setArrival} ariaLabel="Arrived at" step={5} />
          </div>
        )}
      </div>
      <ModalFooter onCancel={onClose}>
        <Button
          disabled={!ready}
          onClick={() => {
            onSubmit({ late: when === "late", arrivedAt });
            onClose();
          }}
        >
          Mark here
        </Button>
      </ModalFooter>
    </Modal>
  );
}
