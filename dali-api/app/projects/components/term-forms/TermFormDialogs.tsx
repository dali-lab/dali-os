import { useUserTimeZone } from "~/hooks/useUserTimeZone";
import { formatDay } from "~/lib/display";
import { useState } from "react";
import { Modal, ModalHeader, ModalCancel } from "~/components/Modal";
import { modalCardClass } from "~/components/os-chrome";
import { Button } from "~/components/ui/Button";
import { DateField } from "~/components/ui/DateField";
import { FormField } from "~/components/ui/FormField";
import { Toggle } from "~/components/ui/Toggle";
import { TimeField } from "~/components/ui/TimeField";
import { Field } from "~/components/ui/modal-fields";
import { useToast } from "~/components/ui/toast";
import {
  defaultReminderMessage,
  remindLabel,
  reminderBlock,
  reminderBlockMessage,
} from "~/forms/lib/form-tracker";
import { postTermFormAction } from "~/projects/lib/term-forms-client";
import { combineEastern, dayBefore, nameList, splitEastern, toast as copy, type TermFormSlot } from "~/projects/lib/term-forms-copy";

const OPEN_TITLE = "term-form-open-title";
const REMIND_TITLE = "term-form-remind-title";

export type OpenDialogProps = {
  mode: "open" | "reopen";
  slot: TermFormSlot;
  termId: string;
  slotLabel: string;
  title: string;
  subtitle: string;
  formId?: string;
  initialClosesAt: string | null;
  canRemind: boolean;
  note?: string | null;
  onClose: () => void;
  onDone: () => void;
};

export function OpenDialog(props: OpenDialogProps) {
  const { mode, slot, termId, slotLabel, title, subtitle, formId, canRemind, note, onClose, onDone } = props;
  const toast = useToast();
  const initialClose = splitEastern(props.initialClosesAt, "23:59");
  const [openDate, setOpenDate] = useState("");
  const [openTime, setOpenTime] = useState("09:00");
  const [closeDate, setCloseDate] = useState(initialClose.date);
  const [closeTime, setCloseTime] = useState(initialClose.time);
  const [remind, setRemind] = useState(true);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const opensAt = mode === "open" ? combineEastern(openDate, openTime) : null;
  const closesAt = combineEastern(closeDate, closeTime);
  const label = mode === "open" ? "Open" : "Reopen";

  async function submit() {
    setPending(true);
    setError(null);
    const res = await postTermFormAction<{ scheduled?: boolean }>({
      intent: mode,
      slot,
      termId,
      formId,
      opensAt: mode === "open" ? (opensAt ?? "") : undefined,
      closesAt: closesAt ?? "",
      remindBeforeClose: canRemind ? (remind && closesAt ? "1" : "0") : undefined,
    });
    setPending(false);
    if (!res.ok) {
      setError(res.error);
      return;
    }
    toast.success(copy.open(slotLabel, closesAt, res.scheduled ? opensAt : null));
    onDone();
  }

  return (
    <Modal open onClose={onClose} labelledBy={OPEN_TITLE} disableEscape={pending} containerClassName={modalCardClass("medium")}>
      <ModalHeader titleId={OPEN_TITLE} title={title} subtitle={subtitle} onClose={onClose} />
      <div className="os-form flex flex-col gap-4">
        {mode === "open" && (
          <Field label="Open on" hint="Eastern time. Leave empty to open it now.">
            <div className="grid grid-cols-[1fr_auto] gap-2">
              <DateField mode="date" value={openDate} onChange={setOpenDate} ariaLabel="Open date" placeholder="Pick a date" />
              <TimeField value={openTime} onChange={setOpenTime} ariaLabel="Open time" />
            </div>
          </Field>
        )}
        <Field label="Close date" hint="Eastern time. Leave empty to keep it open until Core closes it.">
          <div className="grid grid-cols-[1fr_auto] gap-2">
            <DateField mode="date" value={closeDate} onChange={setCloseDate} ariaLabel="Close date" placeholder="Pick a date" />
            <TimeField value={closeTime} onChange={setCloseTime} ariaLabel="Close time" />
          </div>
        </Field>
        {canRemind && (
          <Toggle
            checked={remind && !!closesAt}
            disabled={!closesAt}
            onChange={(e) => setRemind(e.target.checked)}
            tone="os"
            label="Remind missing members the day before"
            description={closesAt ? `Sent ${formatDay(dayBefore(closesAt))} to whoever hasn't responded` : undefined}
          />
        )}
        {note && <p className="text-sm text-muted-foreground">{note}</p>}
      </div>
      {error && <p className="mt-3 text-sm text-destructive">{error}</p>}
      <div className="mt-6 flex items-center justify-end gap-2">
        <ModalCancel onCancel={onClose} disabled={pending} />
        <Button onClick={() => void submit()} pending={pending}>
          {label}
        </Button>
      </div>
    </Modal>
  );
}

export type RemindDialogProps = {
  slot: TermFormSlot;
  termId: string;
  formName: string;
  closesAt: string | null;
  published: boolean;
  lastRemindedAt: string | null;
  names: string[];
  intentGroup?: string;
  onClose: () => void;
  onDone: () => void;
};

export function RemindDialog({ slot, termId, formName, closesAt, published, lastRemindedAt, names, intentGroup, onClose, onDone }: RemindDialogProps) {
  const timeZone = useUserTimeZone();
  const toast = useToast();
  const [message, setMessage] = useState(() => defaultReminderMessage(formName, closesAt ? new Date(closesAt) : null));
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const now = new Date();
  const last = lastRemindedAt ? new Date(lastRemindedAt) : null;
  const block = reminderBlock({ published, lastRemindedAt: last, remindable: names.length, now });

  async function send() {
    setPending(true);
    setError(null);
    const res = await postTermFormAction<{ sent?: number }>({ intent: "remind", slot, termId, message, intentGroup });
    setPending(false);
    if (!res.ok) {
      setError(res.error);
      return;
    }
    toast.success(copy.reminded(res.sent ?? names.length));
    onDone();
  }

  return (
    <Modal open onClose={onClose} labelledBy={REMIND_TITLE} disableEscape={pending} containerClassName={modalCardClass("medium")}>
      <ModalHeader titleId={REMIND_TITLE} title={remindLabel(names.length)} subtitle={nameList(names)} onClose={onClose} />
      <div className="os-form">
        <FormField
          label="Message"
          value={message}
          onChange={setMessage}
          multiline
          rows={4}
          hint="Goes to each person's notifications, and by email or Slack if they get reminders there."
        />
      </div>
      {(error || block) && (
        <p className="mt-2 text-sm text-destructive">{error ?? reminderBlockMessage(block!, last, now, timeZone)}</p>
      )}
      <div className="mt-6 flex items-center justify-end gap-2">
        <ModalCancel onCancel={onClose} disabled={pending} />
        <Button pending={pending} onClick={() => void send()} disabled={pending || block !== null || message.trim() === ""}>
          Send reminder
        </Button>
      </div>
    </Modal>
  );
}
