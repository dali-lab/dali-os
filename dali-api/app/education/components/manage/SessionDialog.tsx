import { useId, useState, type ReactNode } from "react";
import { Repeat } from "lucide-react";
import { Modal, ModalHeader, ModalCancel } from "~/components/Modal";
import { modalCardClass } from "~/components/os-chrome";
import { Button } from "~/components/ui/Button";
import { DateField } from "~/components/ui/DateField";
import { TimeField } from "~/components/ui/TimeField";
import { TextInput } from "~/components/ui/TextInput";
import { TextArea } from "~/components/ui/TextArea";
import { MultiSelect } from "~/components/ui/floating";
import { Notice } from "~/components/ui/Notice";
import { NO_REPEAT, RepeatField, repeatSpecToRRule, type RepeatSpec } from "~/calendar/components/RepeatField";
import type { TermLite } from "~/calendar/lib/series-end";
import { APPLICATION_TZ } from "~/lib/timezone";
import { formatDayLabel, minutesOf, timeFromMinutes } from "./session-times";
import { useCloseOnSave } from "./use-close-on-save";

const FIELD_COL = "flex flex-col gap-2";

export type SessionDraft = {
  date: string;
  start: string;
  end: string;
  title: string;
  location: string;
  recordingUrl: string;
  notes: string;
  journeyModuleIds: string[];
};

export type SessionDialogState =
  | { kind: "new"; draft: SessionDraft }
  | { kind: "edit"; sessionId: string; label: string; draft: SessionDraft; deletable: boolean };

type SessionDialogProps = {
  state: SessionDialogState;
  onClose: () => void;
  onDelete?: () => void;
  terms: TermLite[];
  connected?: ReactNode;
  journeyModules?: { id: string; title: string }[] | null;
  emsRoom?: { roomName: string; reservationId: number } | null;
};

export function SessionDialog({ state, ...props }: Omit<SessionDialogProps, "state"> & { state: SessionDialogState | null }) {
  return state && <OpenSessionDialog key={state.kind === "edit" ? state.sessionId : "new"} state={state} {...props} />;
}

function OpenSessionDialog({ state, onClose, onDelete, terms, connected, journeyModules, emsRoom }: SessionDialogProps) {
  const titleId = useId();
  const formId = useId();
  const { Form, pending, error } = useCloseOnSave(onClose);
  const [draft, setDraft] = useState<SessionDraft>(state.draft);
  const [repeat, setRepeat] = useState<RepeatSpec>(NO_REPEAT);

  const isNew = state.kind === "new";
  const set = (patch: Partial<SessionDraft>) => setDraft({ ...draft, ...patch });

  const setStart = (start: string) => {
    if (!start) return set({ start });
    const duration = draft.end && draft.start ? minutesOf(draft.end) - minutesOf(draft.start) : 60;
    set({ start, end: timeFromMinutes(minutesOf(start) + Math.max(duration, 15)) });
  };

  const anchor = draft.date && draft.start ? `${draft.date}T${draft.start}` : draft.date;
  const rule = isNew ? repeatSpecToRRule(repeat, anchor, APPLICATION_TZ) : null;

  return (
    <Modal open onClose={onClose} labelledBy={titleId} containerClassName={modalCardClass("large")}>
      <ModalHeader
        titleId={titleId}
        title={draft.date ? formatDayLabel(draft.date) : "Pick a date"}
        subtitle={isNew ? "New session" : state.label}
        onClose={onClose}
      />
      <Form id={formId} method="post" className="os-form flex flex-col gap-4">
        <input type="hidden" name="intent" value={isNew ? "add-session" : "update-session"} />
        {!isNew && <input type="hidden" name="sessionId" value={state.sessionId} />}
        <input type="hidden" name="datetime" value={draft.date && draft.start ? `${draft.date}T${draft.start}` : ""} />
        <input type="hidden" name="endsAt" value={draft.date && draft.end ? `${draft.date}T${draft.end}` : ""} />
        {rule && <input type="hidden" name="recurrence" value={rule} />}

        <label className={FIELD_COL}>
          <span className="os-field-label">Topic</span>
          <TextInput
            name="title"
            value={draft.title}
            onChange={(e) => set({ title: e.target.value })}
            placeholder="e.g. Intro to soldering"
          />
        </label>

        <div className="grid gap-3 sm:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)_minmax(0,1fr)]">
          <div className={FIELD_COL}>
            <span className="os-field-label">Date</span>
            <DateField mode="date" value={draft.date} onChange={(date) => set({ date })} className="w-full" ariaLabel="Session date" />
          </div>
          <div className={FIELD_COL}>
            <span className="os-field-label">Starts</span>
            <TimeField value={draft.start} onChange={setStart} className="w-full" ariaLabel="Start time" />
          </div>
          <div className={FIELD_COL}>
            <span className="os-field-label">Ends</span>
            <TimeField value={draft.end} onChange={(end) => set({ end })} className="w-full" ariaLabel="End time" />
          </div>
        </div>

        {isNew && (
          <div className="flex flex-col gap-1.5">
            <div className="flex items-start gap-2">
              <Repeat className="mt-2 size-icon shrink-0 text-muted-foreground" aria-hidden />
              <div className="min-w-0 flex-1">
                <RepeatField
                  value={repeat}
                  onChange={setRepeat}
                  anchorLocal={anchor}
                  terms={terms}
                  labelClassName="sr-only"
                />
              </div>
            </div>
            {rule && (
              <p className="pl-6 text-xs text-muted-foreground">
                Each repeat becomes its own session, up to 60. Rename or move any of them afterward.
              </p>
            )}
          </div>
        )}

        <div className="grid gap-3 sm:grid-cols-2">
          <label className={FIELD_COL}>
            <span className="os-field-label">Location</span>
            <TextInput name="location" value={draft.location} onChange={(e) => set({ location: e.target.value })} placeholder="Sudikoff 007" />
            {emsRoom && (
              <span className="text-xs text-muted-foreground">
                {draft.location.trim() === emsRoom.roomName
                  ? `Booked in EMS (EMS #${emsRoom.reservationId}). Typing a different room removes the booking.`
                  : `Saving removes the EMS booking (EMS #${emsRoom.reservationId}) from DALI OS. Cancel it in EMS yourself.`}
              </span>
            )}
          </label>
          <label className={FIELD_COL}>
            <span className="os-field-label">Recording URL</span>
            <TextInput
              type="url"
              name="recordingUrl"
              value={draft.recordingUrl}
              onChange={(e) => set({ recordingUrl: e.target.value })}
              placeholder="Optional"
            />
          </label>
        </div>

        {journeyModules && (
          <div className={FIELD_COL}>
            <span className="os-field-label">Journey modules</span>
            <input type="hidden" name="journeyModulesField" value="1" />
            <MultiSelect
              name="journeyModuleId"
              values={draft.journeyModuleIds}
              onChange={(journeyModuleIds) => set({ journeyModuleIds })}
              options={journeyModules.map((m, i) => ({ value: m.id, label: `Module ${i + 1}: ${m.title}` }))}
              placeholder="None linked"
              emptyLabel="This journey has no modules yet"
              ariaLabel="Journey modules"
            />
            {rule && draft.journeyModuleIds.length > 0 && (
              <p className="text-xs text-muted-foreground">Every repeat gets these modules. Change any session afterward.</p>
            )}
          </div>
        )}

        <label className={FIELD_COL}>
          <span className="os-field-label">Notes for students</span>
          <TextArea
            name="notes"
            rows={3}
            value={draft.notes}
            onChange={(e) => set({ notes: e.target.value })}
            placeholder="Prep work, what to bring, links. Students see this on the course page."
          />
        </label>
        {error && <Notice tone="danger">{error}</Notice>}
      </Form>

      {connected && <div className="mt-5">{connected}</div>}

      <div className="mt-6 flex items-center justify-between gap-2">
        <div>
          {!isNew && state.deletable && onDelete && (
            <Button variant="ghost" tone="danger" onClick={onDelete}>
              Delete
            </Button>
          )}
        </div>
        <div className="flex items-center gap-2">
          <ModalCancel onCancel={onClose} />
          <Button
            type="submit"
            form={formId}
            pending={pending}
            disabledReason={
              !draft.date || !draft.start || !draft.end ? "Pick a day and both times." : draft.end <= draft.start && "The end has to be after the start."
            }
          >
            {isNew ? (rule ? "Add sessions" : "Add session") : "Save"}
          </Button>
        </div>
      </div>
    </Modal>
  );
}
