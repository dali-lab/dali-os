import { personOption } from "~/components/ui/PersonPicker";
import { useEffect, useId, useRef, useState } from "react";
import { Avatar } from "~/components/ui/Avatar";
import { useFetcher } from "react-router";
import { ChevronDown } from "lucide-react";
import { Button } from "~/components/ui/Button";
import { DateField } from "~/components/ui/DateField";
import { TextArea } from "~/components/ui/TextArea";
import { Menu, Popover, Select } from "~/components/ui/floating";
import { useToast } from "~/components/ui/toast";
import { StatusMark } from "~/components/ui/Pill";
import { cn } from "~/lib/cn";
import { formatDateShort } from "~/lib/display";
import type { StatusMeaning } from "~/lib/status-meaning";
import type { MemberWarningCase } from "../lib/warnings.server";
import {
  WARNING_OUTCOMES,
  outcomeFor,
  type WarningCaseInput,
  type WarningOutcome,
  type WarningStage,
} from "../lib/warnings";

type Person = { id: string; name: string; photoUrl: string | null };
type ActionResult = { ok: true; message: string } | { ok: false; error: string };
type CaseFields = Pick<
  WarningCaseInput,
  "investigatorId" | "willAcceptReapp" | "stage" | "meeting1On" | "meeting1Notes" | "meeting2On" | "meeting2Notes"
>;


const OUTCOME_MARK: Record<WarningOutcome, StatusMeaning> = {
  pending: "waiting",
  ok_to_reapp: "done",
  dropped: "stopped",
};

const outcomeLabel = (o: WarningOutcome) => WARNING_OUTCOMES.find((x) => x.value === o)!.label;

const formatDate = (iso: string) => formatDateShort(iso, "UTC", { withYear: true });

export function WarningCaseSection({ warnings, people }: { warnings: MemberWarningCase[]; people: Person[] }) {
  if (warnings.length === 0) return null;
  return (
    <section aria-label="Warnings" className="flex shrink-0 flex-col gap-4">
      {warnings.map((w) => (
        <WarningCaseCard key={w.id} warning={w} people={people} />
      ))}
    </section>
  );
}

function WarningCaseCard({ warning, people }: { warning: MemberWarningCase; people: Person[] }) {
  const fetcher = useFetcher<ActionResult>();
  const toast = useToast();
  const handled = useRef<unknown>(null);
  const saved: CaseFields = {
    investigatorId: warning.investigatorId,
    willAcceptReapp: warning.willAcceptReapp,
    stage: warning.stage as WarningStage,
    meeting1On: warning.meeting1On,
    meeting1Notes: warning.meeting1Notes,
    meeting2On: warning.meeting2On,
    meeting2Notes: warning.meeting2Notes,
  };
  const [draft, setDraft] = useState<CaseFields>(saved);
  const busy = fetcher.state !== "idle";

  useEffect(() => {
    const d = fetcher.data;
    if (!d || handled.current === d) return;
    handled.current = d;
    if (d.ok) toast.success(d.message);
    else {
      toast.error(d.error);
      setDraft(saved);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [fetcher.data, toast]);

  const post = (fields: Record<string, string>) =>
    fetcher.submit({ id: warning.id, ...fields }, { method: "post", action: "/mentorship/warnings" });

  const save = (patch: Partial<CaseFields>) => {
    setDraft((d) => ({ ...d, ...patch }));
    post({ intent: "case", ...patch });
  };

  const resolved = warning.status === "resolved";
  const [outcome, setOutcome] = useState<WarningOutcome>(
    resolved ? outcomeFor(warning.stage) : "pending",
  );
  return (
    <article className="flex flex-col gap-4 rounded-os-card bg-background px-6 py-5">
      <header className="flex items-start gap-3">
        <h3 className="flex-1 text-lg font-bold leading-6 text-foreground">Warning</h3>
        <Menu
          align="right"
          ariaLabel="Warning status"
          trigger={
            <Button variant="secondary" size="sm" disabled={busy}>
              <StatusMark meaning={OUTCOME_MARK[outcome]} />
              {outcomeLabel(outcome)}
              <ChevronDown className="size-icon-sm" aria-hidden />
            </Button>
          }
        >
          {WARNING_OUTCOMES.map((o) => (
            <Menu.Item
              key={o.value}
              label={o.label}
              icon={<StatusMark meaning={OUTCOME_MARK[o.value]} />}
              selected={outcome === o.value}
              onSelect={() => {
                setOutcome(o.value);
                post({ intent: "outcome", outcome: o.value });
              }}
            >
              {o.label}
            </Menu.Item>
          ))}
        </Menu>
      </header>

      <div className="flex flex-col items-start gap-5 xl:flex-row xl:gap-6">
        <div className="flex min-w-0 flex-1 flex-col gap-3.5">
          <p className={cn("whitespace-pre-wrap text-base leading-6 text-foreground", !warning.notes && "italic text-os-muted")}>
            {warning.notes || "No notes."}
          </p>
          <div className="flex flex-col gap-2">
            <span className="text-sm leading-4 text-muted-foreground">
              {[formatDate(warning.occurredOn), warning.termCode].filter(Boolean).join(" · ")}
            </span>
            {warning.submittedBy && (
              <span className="flex items-center gap-2 text-sm leading-4 text-muted-foreground">
                <Avatar name={warning.submittedBy} size="xs" />
                <span>
                  Submitted by <b className="font-bold text-foreground">{warning.submittedBy}</b>
                </span>
              </span>
            )}
          </div>
        </div>
        <div className="flex w-full flex-col gap-2 xl:w-[300px] xl:shrink-0 2xl:w-[380px]">
          <FieldRow label="Investigator">
            <Select
              value={draft.investigatorId}
              options={[{ value: "", label: "Unassigned" }, ...people.map(personOption)]}
              onChange={(v) => save({ investigatorId: v })}
              ariaLabel="Investigator"
              buttonClassName="w-full"
            />
          </FieldRow>
          <MeetingField
            n={1}
            savedDate={saved.meeting1On}
            savedNotes={saved.meeting1Notes}
            busy={busy}
            onSave={(date, notes) => save({ meeting1On: date, meeting1Notes: notes })}
          />
          <MeetingField
            n={2}
            savedDate={saved.meeting2On}
            savedNotes={saved.meeting2Notes}
            busy={busy}
            onSave={(date, notes) => save({ meeting2On: date, meeting2Notes: notes })}
          />
        </div>
      </div>
    </article>
  );
}

function FieldRow({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="flex items-center gap-3">
      <span className="w-[90px] shrink-0 text-sm leading-4 text-muted-foreground">{label}</span>
      <div className="min-w-0 flex-1">{children}</div>
    </div>
  );
}

function MeetingField({
  n,
  savedDate,
  savedNotes,
  busy,
  onSave,
}: {
  n: 1 | 2;
  savedDate: string;
  savedNotes: string;
  busy: boolean;
  onSave: (date: string, notes: string) => void;
}) {
  const [localDate, setLocalDate] = useState(savedDate);
  const [localNotes, setLocalNotes] = useState(savedNotes);
  const id = `${useId()}-meeting-${n}`;
  const dirty = localDate !== savedDate || localNotes !== savedNotes;
  return (
    <FieldRow label={`Meeting ${n}`}>
      <Popover
        align="right"
        ariaLabel={`Meeting ${n}`}
        trigger={
          <Button variant="secondary" className="w-full min-w-0 justify-between">
            <span className={cn("truncate", !savedDate && "text-foreground")}>
              {savedDate ? formatDate(savedDate) : "Not scheduled"}
              {savedNotes ? " · Notes added" : ""}
            </span>
            <ChevronDown className="size-icon-sm shrink-0 text-muted-foreground" aria-hidden />
          </Button>
        }
      >
        {(close) => (
          <div className="flex w-[min(340px,calc(100vw-3rem))] flex-col gap-3 p-1">
            <div className="flex flex-col gap-1">
              <span className="text-xs text-muted-foreground">Date</span>
              <DateField mode="date" value={localDate} onChange={setLocalDate} ariaLabel={`Meeting ${n} date`} />
            </div>
            <div className="flex flex-col gap-1">
              <label htmlFor={`${id}-notes`} className="text-xs text-muted-foreground">
                Notes
              </label>
              <TextArea
                id={`${id}-notes`}
                rows={4}
                value={localNotes}
                onChange={(e) => setLocalNotes(e.target.value)}
                placeholder="What was discussed?"
              />
            </div>
            <div className="flex justify-end gap-2">
              <Button
                variant="ghost"
                size="sm"
                onClick={() => {
                  setLocalDate(savedDate);
                  setLocalNotes(savedNotes);
                  close();
                }}
              >
                Cancel
              </Button>
              <Button
                size="sm"
                pending={busy}
                disabled={!dirty}
                onClick={() => {
                  onSave(localDate, localNotes);
                  close();
                }}
              >
                Save
              </Button>
            </div>
          </div>
        )}
      </Popover>
    </FieldRow>
  );
}
