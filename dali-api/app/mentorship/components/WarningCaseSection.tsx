import { useEffect, useId, useRef, useState } from "react";
import { Avatar } from "~/components/ui/Avatar";
import { useFetcher } from "react-router";
import { ChevronDown } from "lucide-react";
import { DateField } from "~/components/ui/DateField";
import { Popover, Select } from "~/components/ui/floating";
import { useToast } from "~/components/ui/toast";
import { cn } from "~/lib/cn";
import type { MemberWarningCase } from "../lib/warnings.server";
import { WARNING_STAGES, stageLabel, type WarningCaseInput, type WarningStage } from "../lib/warnings";

type Person = { id: string; name: string };
type ActionResult = { ok: true; message: string } | { ok: false; error: string };
type CaseFields = Pick<
  WarningCaseInput,
  "investigatorId" | "willAcceptReapp" | "stage" | "meeting1On" | "meeting1Notes" | "meeting2On" | "meeting2Notes"
>;

const REAPP_OPTIONS = [
  { value: "", label: "Not decided" },
  { value: "yes", label: "Yes" },
  { value: "no", label: "No" },
];

const STAGE_TONE: Record<string, string> = {
  pending: "bg-os-amber/15 text-os-amber",
  pre_meeting_1: "bg-os-amber/15 text-os-amber",
  pre_meeting_2: "bg-os-amber/15 text-os-amber",
  ok_to_reapp: "bg-os-green/15 text-os-green",
  dropped: "bg-os-red/15 text-os-red",
};

const FIELD =
  "flex w-full min-w-0 items-center justify-between gap-2 rounded-[10px] bg-os-card px-3 py-[7px] text-[13px] font-semibold leading-4 text-foreground transition-colors hover:bg-os-card-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-os-accent/40";

const formatDate = (iso: string) =>
  new Date(`${iso}T00:00:00`).toLocaleDateString(undefined, { month: "short", day: "numeric", year: "numeric" });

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
    fetcher.submit({ id: warning.id, ...fields }, { method: "post", action: "/core/warnings" });

  const save = (patch: Partial<CaseFields>) => {
    setDraft((d) => ({ ...d, ...patch }));
    post({ intent: "case", ...patch });
  };

  const resolved = warning.status === "resolved";
  return (
    <article className="flex flex-col gap-4 rounded-[14px] bg-os-bg px-6 py-5">
      <header className="flex items-start gap-3">
        <span aria-hidden className={cn("relative top-2.5 size-2 shrink-0 rounded-sm", resolved ? "bg-os-muted" : "bg-os-red")} />
        <h3 className="flex-1 text-lg font-bold leading-6 text-foreground">Warning</h3>
        <Popover
          align="right"
          ariaLabel="Warning status"
          trigger={
            <button
              type="button"
              className={cn(
                "inline-flex items-center gap-1.5 rounded-full py-1.5 pl-3.5 pr-2.5 text-[13px] font-bold leading-4",
                resolved ? "bg-os-container text-os-grey" : STAGE_TONE[draft.stage] ?? STAGE_TONE.pending,
              )}
            >
              {resolved ? "Resolved" : stageLabel(draft.stage)}
              <ChevronDown className="size-3.5" strokeWidth={2.4} aria-hidden />
            </button>
          }
        >
          {(close) => (
            <div className="flex min-w-[240px] flex-col gap-1 p-1">
              <span className="px-2 pb-1 text-xs text-os-grey">Status</span>
              {WARNING_STAGES.map((st) => (
                <button
                  key={st.value}
                  type="button"
                  role="menuitemradio"
                  aria-checked={draft.stage === st.value}
                  onClick={() => {
                    save({ stage: st.value as WarningStage });
                    close();
                  }}
                  className={cn(
                    "rounded-md px-2 py-1.5 text-left text-sm hover:bg-os-card",
                    draft.stage === st.value ? "font-bold text-foreground" : "text-os-grey",
                  )}
                >
                  {st.label}
                </button>
              ))}
              <div className="mt-1 flex flex-col gap-1 border-t border-os-container px-2 pt-2">
                <span className="text-xs text-os-grey">Can reapply</span>
                <Select
                  value={draft.willAcceptReapp}
                  options={REAPP_OPTIONS}
                  onChange={(v) => save({ willAcceptReapp: v as CaseFields["willAcceptReapp"] })}
                  ariaLabel="Can reapply"
                  buttonClassName={FIELD}
                />
              </div>
              <button
                type="button"
                disabled={busy}
                onClick={() => {
                  post({ intent: "status", status: resolved ? "open" : "resolved" });
                  close();
                }}
                className="mx-2 mt-2 rounded-full bg-foreground px-3 py-1.5 text-[13px] font-bold text-os-bg disabled:opacity-50"
              >
                {resolved ? "Reopen" : "Mark resolved"}
              </button>
            </div>
          )}
        </Popover>
      </header>

      <div className="flex flex-col items-start gap-5 xl:flex-row xl:gap-6">
        <div className="flex min-w-0 flex-1 flex-col gap-3.5 pl-5">
          <p className={cn("whitespace-pre-wrap text-base leading-6 text-foreground", !warning.notes && "italic text-os-muted")}>
            {warning.notes || "No notes."}
          </p>
          <div className="flex flex-col gap-2">
            <span className="text-[13px] leading-4 text-os-grey">
              {[formatDate(warning.occurredOn), warning.termCode].filter(Boolean).join(" · ")}
            </span>
            {warning.submittedBy && (
              <span className="flex items-center gap-2 text-[13px] leading-4 text-os-grey">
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
              options={[{ value: "", label: "Unassigned" }, ...people.map((p) => ({ value: p.id, label: p.name }))]}
              onChange={(v) => save({ investigatorId: v })}
              ariaLabel="Investigator"
              buttonClassName={FIELD}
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
      <span className="w-[90px] shrink-0 text-[13px] leading-4 text-os-grey">{label}</span>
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
        panelClassName="w-[min(360px,calc(100vw-2rem))]"
        trigger={
          <button type="button" className={FIELD}>
            <span className={cn("truncate", !savedDate && "text-foreground")}>
              {savedDate ? formatDate(savedDate) : "Not scheduled"}
              {savedNotes ? " · Notes added" : ""}
            </span>
            <ChevronDown className="size-3.5 shrink-0 text-os-grey" strokeWidth={2.4} aria-hidden />
          </button>
        }
      >
        {(close) => (
          <div className="flex flex-col gap-3 p-1">
            <div className="flex flex-col gap-1">
              <span className="text-xs text-os-grey">Date</span>
              <DateField mode="date" value={localDate} onChange={setLocalDate} ariaLabel={`Meeting ${n} date`} />
            </div>
            <div className="flex flex-col gap-1">
              <label htmlFor={`${id}-notes`} className="text-xs text-os-grey">
                Notes
              </label>
              <textarea
                id={`${id}-notes`}
                rows={4}
                value={localNotes}
                onChange={(e) => setLocalNotes(e.target.value)}
                placeholder="What was discussed?"
                className="w-full resize-y rounded-os-item border border-os-container bg-transparent px-3 py-2 text-sm text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-os-accent/40"
              />
            </div>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                className="text-[12px] font-semibold text-os-grey hover:text-foreground"
                onClick={() => {
                  setLocalDate(savedDate);
                  setLocalNotes(savedNotes);
                  close();
                }}
              >
                Cancel
              </button>
              <button
                type="button"
                className="os-btn-primary os-btn-primary--sm"
                disabled={busy || !dirty}
                onClick={() => {
                  onSave(localDate, localNotes);
                  close();
                }}
              >
                Save
              </button>
            </div>
          </div>
        )}
      </Popover>
    </FieldRow>
  );
}
