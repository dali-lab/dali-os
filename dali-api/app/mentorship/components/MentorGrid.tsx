import { Button } from "~/components/ui/Button";
import { Fragment, useEffect, useState, type MouseEvent } from "react";
import { useRevalidator } from "react-router";

import { FileText, Plus, Send, Trash2 } from "lucide-react";
import { Avatar } from "~/components/ui/Avatar";
import { Select, Tooltip } from "~/components/ui/floating";
import { useOsChrome } from "~/components/os-chrome";
import { SkeletonText } from "~/components/ui/Skeleton";
import { cn } from "~/lib/cn";
import { VIBE_META, type Vibe } from "../lib/vibe";
import { useAnyNoteOpen } from "../lib/open-note";
import { cachedNoteText, loadNoteText } from "../lib/note-text";
import { VibePill } from "./VibePill";
import type {
  GridCell,
  GridMenteeRow,
  GridMentorGroup,
  GridPerson,
} from "../lib/mentor-grid.server";
import { domainTermForms, type DomainTermForms, type TermForms } from "../lib/term-forms";
import { FormStateBadge, WeekFormsDialog, type WeekFormSide } from "./TermFormStatus";
import { MentorNoteOverlay } from "./MentorNoteOverlay";

// Core-only inline editing (behind the mentorship-manage flag). When present,
// each mentee row gains a reassign picker + a remove button. Left undefined for
// plain viewers and the hub, which stay read-only.
export type MentorGridEdit = {
  busy: boolean;
  // Reassign candidates for this row — roster mentors in the row's domain. The
  // current mentor is added by the grid itself (it knows the group), so this
  // may safely omit it.
  mentorOptionsFor: (row: GridMenteeRow) => { value: string; label: string }[];
  onReassign: (row: GridMenteeRow, mentorUserId: string) => void;
  onRemove: (row: GridMenteeRow) => void;
};

// Every week column is exactly this wide, header and cells alike.
const WEEK_COL = "2.5rem";
const IDENTITY_COL = "17rem";
// The check-in whose forms the Form pills open.
const FORM_WEEK = 5;
// The roomy hover card used by the week circles and the check-in bubble.
const POPUP = "!max-w-[320px] !rounded-xl !border-border !bg-card !p-4 !text-sm !text-foreground";

// An unfilled week (no note, or a note with no rating): the upcoming-week ring, but solid.
const UNFILLED = "border border-border text-os-muted";
function fullName(u: GridPerson) {
  return `${u.firstName} ${u.lastName}`.trim();
}

// Core-only Slack nudge for a mentor. Shown only when the mentor has at least
// one unfilled note.
export type MentorGridNudge = {
  count: number;
  busy: boolean;
  onNudge: () => void;
};

type GridProps = {
  weeks: number[];
  currentWeek: number | null;
  termId: string;
  // Flags due-but-unwritten weeks in red — reserved for core/admin oversight.
  highlightMissing: boolean;
  // Overrides the mentor's name in the group header (the hub shows one group
  // where the viewer is the mentor, so it reads "My mentees").
  heading?: string;
  edit?: MentorGridEdit;
  termForms?: TermForms;
};

// One mentor on their own — the hub's "My mentees".
export function MentorGrid({
  group,
  nudge,
  ...rest
}: GridProps & { group: GridMentorGroup; nudge?: MentorGridNudge }) {
  return <MentorGridTable groups={[group]} nudgeFor={() => nudge} {...rest} />;
}

// Mentor cards: one soft card per mentor (collapsible, open by default) with a
// compact row per mentee. Every card uses the same column template, so the week
// numbers and circles line up in every row of every card.
export function MentorGridTable({
  groups,
  nudgeFor,
  weeks,
  currentWeek,
  termId,
  highlightMissing,
  heading,
  edit,
  termForms,
}: GridProps & {
  groups: GridMentorGroup[];
  nudgeFor?: (group: GridMentorGroup) => MentorGridNudge | undefined;
}) {
  const formsFor = (domainId: string) => (termForms ? domainTermForms(termForms, domainId) : null);
  const showForms = groups.some((g) =>
    g.rows.some((r) => {
      const f = formsFor(r.domainId);
      return f?.mentee.form || f?.mentor.form;
    }),
  );
  // The note open in the overlay; the cards stay mounted behind it.
  const [openNoteId, setOpenNoteId] = useState<string | null>(null);
  const { revalidate } = useRevalidator();
  // One template for every row of every card: identity, exactly ten equal
  // compact week columns, then (when forms are linked) a rightmost column for
  // the Form pills that takes the remaining width.
  const columns = [
    IDENTITY_COL,
    // Ten equal week columns; the Week 5 check-in bubble takes one more of the
    // same width right after week 5, so it reads as part of the timeline.
    ...(weeks.length === 0
      ? [WEEK_COL]
      : weeks.flatMap((w) => [WEEK_COL, ...(showForms && w === FORM_WEEK ? [WEEK_COL] : [])])),
    edit ? "auto" : null,
  ]
    .filter(Boolean)
    .join(" ");
  return (
    <div className="flex flex-col gap-6">
      {groups.map((group) => (
        <MentorGroup
          key={group.mentor.id}
          group={group}
          weeks={weeks}
          heading={heading}
          nudge={nudgeFor?.(group)}
          columns={columns}
          currentWeek={currentWeek}
          termId={termId}
          highlightMissing={highlightMissing}
          edit={edit}
          formsFor={formsFor}
          showForms={showForms}
          onOpenNote={(id) => {
            // Dev-preview notes have nothing to load.
            if (!id.startsWith("mock-")) setOpenNoteId(id);
          }}
        />
      ))}
      <MentorNoteOverlay
        noteId={openNoteId}
        onClose={() => {
          setOpenNoteId(null);
          void revalidate();
        }}
        onRated={() => void revalidate()}
      />
    </div>
  );
}

function MentorGroup({
  group,
  weeks,
  heading,
  nudge,
  columns,
  currentWeek,
  termId,
  highlightMissing,
  edit,
  formsFor,
  showForms,
  onOpenNote,
}: {
  group: GridMentorGroup;
  weeks: number[];
  heading?: string;
  nudge?: MentorGridNudge;
  columns: string;
  currentWeek: number | null;
  termId: string;
  highlightMissing: boolean;
  edit?: MentorGridEdit;
  formsFor: (domainId: string) => DomainTermForms | null;
  showForms: boolean;
  onOpenNote: (noteId: string) => void;
}) {
  const { panel } = useOsChrome();
  const [open, setOpen] = useState(true);
  const [dialog, setDialog] = useState<WeekFormSide[] | null>(null);
  const mentorName = fullName(group.mentor);

  // The mentor answers one form per domain; every Form pill in the card shares
  // one mentor entry — the first with a response, else the first linked.
  const mentorSlots = group.rows.flatMap((r) => {
    const slot = formsFor(r.domainId)?.mentor;
    return slot?.form ? [slot] : [];
  });
  const mentorSlot = mentorSlots.find((sl) => sl.responses[group.mentor.id]) ?? mentorSlots[0];
  const mentorSide: WeekFormSide = {
    role: "mentor",
    personId: group.mentor.id,
    photoUrl: group.mentor.photoUrl,
    personName: mentorName,
    formName: mentorSlot?.form?.name ?? null,
    response: mentorSlot?.responses[group.mentor.id],
  };
  const menteeSide = (row: GridMenteeRow): WeekFormSide => {
    const slot = formsFor(row.domainId)?.mentee;
    return {
      role: "mentee",
      personId: row.menteeId,
      photoUrl: row.mentee.photoUrl,
      personName: fullName(row.mentee),
      formName: slot?.form?.name ?? null,
      response: slot?.responses[row.menteeId],
    };
  };

  return (
    <section className={cn(panel, "flex flex-col px-5 py-3")}>
      <div className="flex items-center gap-2">
        <button
          type="button"
          onClick={() => setOpen((o) => !o)}
          aria-expanded={open}
          className="flex min-w-0 items-center gap-2 text-left"
        >
          {heading ? (
            <span className="font-medium text-foreground">{heading}</span>
          ) : (
            <>
              <Avatar photoUrl={group.mentor.photoUrl} name={mentorName} size="sm" userId={group.mentor.id} />
              <span className="truncate font-medium text-foreground">{mentorName}</span>
            </>
          )}
        </button>
        {nudge && nudge.count > 0 && (
          <Tooltip content={`Slack-DM ${mentorName} about their ${nudge.count} unfilled note${nudge.count === 1 ? "" : "s"}`}>
            <Button
              onClick={nudge.onNudge}
              pending={nudge.busy}
              variant="secondary" size="sm" className="ml-auto shrink-0"
            >
              <Send className="size-icon-sm text-muted-foreground" aria-hidden />
              Nudge
            </Button>
          </Tooltip>
        )}
      </div>
      {open && (
        <div className="relative overflow-x-auto">
          <div role="table" className="min-w-max pt-1">
            {edit && (
              <div
                role="row"
                className="grid items-end gap-x-1 pt-1 text-[11px] font-medium text-muted-foreground"
                style={{ gridTemplateColumns: columns }}
              >
                <span role="columnheader"><span className="sr-only">Mentee</span></span>
                {weeks.map((w) => (
                  <Fragment key={w}>
                    <span role="columnheader" className="sr-only">Week {w}</span>
                    {showForms && w === FORM_WEEK && <span />}
                  </Fragment>
                ))}
                <span role="columnheader" className="pl-3">Mentor</span>
              </div>
            )}
            {group.rows.map((row, i) => {
              const side = menteeSide(row);
              return (
                <div
                  key={row.key}
                  role="row"
                  className={cn(
                    "grid items-center gap-x-1 py-2",
                    i > 0 && "border-t border-border",
                  )}
                  style={{ gridTemplateColumns: columns }}
                >
                  <div role="cell" className="flex min-w-0 items-center gap-3 pr-3">
                    <Avatar photoUrl={row.mentee.photoUrl} name={fullName(row.mentee)} size="sm" className="shrink-0" />
                    <div className="flex min-w-0 flex-col leading-tight">
                      <span className="truncate font-medium text-foreground" title={fullName(row.mentee)}>
                        {fullName(row.mentee)}
                      </span>
                      <span className="text-xs text-muted-foreground">
                        {row.projectName} · {row.domainCode}
                      </span>
                    </div>
                  </div>
                  {row.cells.map((cell) => (
                    <Fragment key={cell.week}>
                      <div role="cell" className="flex justify-center">
                        <GridCellView
                          cell={cell}
                          row={row}
                          termId={termId}
                          highlightMissing={highlightMissing}
                          isCurrent={cell.week === currentWeek}
                          onOpenNote={onOpenNote}
                        />
                      </div>
                      {showForms && cell.week === FORM_WEEK && (
                        <div role="cell" className="flex justify-center">
                          <FormBubble
                            mentor={Boolean(mentorSide.response)}
                            mentee={Boolean(side.response)}
                            mentorName={mentorName}
                            menteeName={fullName(row.mentee)}
                            ariaLabel={`Open Week ${FORM_WEEK} forms, ${mentorName} and ${fullName(row.mentee)}`}
                            onClick={() => setDialog([mentorSide, side])}
                          />
                        </div>
                      )}
                    </Fragment>
                  ))}
                  {edit && (
                    <div role="cell" className="pl-3 whitespace-nowrap">
                      <div className="inline-flex items-center gap-2">
                        <Select
                          ariaLabel={`Reassign ${fullName(row.mentee)}'s mentor`}
                          value={group.mentor.id}
                          onChange={(v) => {
                            if (v && v !== group.mentor.id) edit.onReassign(row, v);
                          }}
                          options={[
                            { value: group.mentor.id, label: mentorName },
                            ...edit.mentorOptionsFor(row).filter((o) => o.value !== group.mentor.id),
                          ]}
                          buttonClassName="min-w-[9rem]"
                        />
                        {row.manual && (
                          <span className="text-[10px] text-muted-foreground">manual</span>
                        )}
                        <button
                          type="button"
                          onClick={() => edit.onRemove(row)}
                          disabled={edit.busy}
                          className="text-muted-foreground hover:text-destructive disabled:opacity-50"
                          title="Remove pairing"
                        >
                          <Trash2 className="size-icon" aria-hidden />
                          <span className="sr-only">Remove {fullName(row.mentee)} pairing</span>
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      )}
      <WeekFormsDialog open={dialog != null} onClose={() => setDialog(null)} sides={dialog ?? []} />
    </section>
  );
}

// The Week 5 check-in as a bubble in the timeline: left half = the mentor's
// form, right half = the mentee's. Both halves filled = both submitted, one
// half = only that person has, empty = neither.
function FormBubble({
  mentor,
  mentee,
  mentorName,
  menteeName,
  ariaLabel,
  onClick,
}: {
  mentor: boolean;
  mentee: boolean;
  mentorName: string;
  menteeName: string;
  ariaLabel: string;
  onClick: () => void;
}) {
  const row = (name: string, done: boolean, role: string) => (
    <div className="flex items-center gap-3">
      <span className="flex min-w-0 flex-1 flex-col leading-tight">
        <span className="truncate font-medium">{name}</span>
        <span className="text-xs text-muted-foreground">{role}</span>
      </span>
      <span className={cn("inline-flex items-center gap-1.5 text-xs", done ? "font-medium" : "text-muted-foreground")}>
        {done ? "Submitted" : "Not submitted"}
        <FormStateBadge done={done} label={role} />
      </span>
    </div>
  );
  return (
    <Tooltip
      variant="rich"
      className={cn(POPUP, "!min-w-[260px]")}
      content={
        <div className="flex flex-col gap-3">
          <span className="font-semibold">Week {FORM_WEEK} check-in form</span>
          {row(mentorName, mentor, "Mentor")}
          {row(menteeName, mentee, "Mentee")}
        </div>
      }
    >
      <button
        type="button"
        onClick={onClick}
        aria-label={ariaLabel}
        className="relative inline-flex h-6 w-6 items-center justify-center overflow-hidden rounded-full border border-border transition hover:ring-2 hover:ring-border hover:ring-offset-1"
      >
        <span aria-hidden className={cn("absolute inset-y-0 left-0 w-1/2", mentor && "bg-os-green")} />
        <span aria-hidden className={cn("absolute inset-y-0 right-0 w-1/2", mentee && "bg-os-green")} />
        <FileText aria-hidden className={cn("relative size-icon-sm", mentor && mentee ? "text-card" : "text-muted-foreground")} />
      </button>
    </Tooltip>
  );
}

function prefetchRow(row: GridMenteeRow) {
  for (const c of row.cells) if (c.state === "submitted" && c.noteId && c.canOpen !== false) void loadNoteText(c.noteId);
}

export function NotePreview({ noteId, week, vibe }: { noteId: string; week: number; vibe?: Vibe | null }) {
  const [text, setText] = useState(() => cachedNoteText(noteId));
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    let live = true;
    loadNoteText(noteId)
      .then((t) => live && setText(t))
      .catch(() => live && setFailed(true));
    return () => {
      live = false;
    };
  }, [noteId]);
  const loading = !failed && text === null;
  const state = failed ? "Couldn't load this note" : loading || text || vibe ? null : "Nothing written yet";
  return (
    <div className="flex flex-col gap-1.5">
      <div className="flex items-center gap-2">
        <span className="text-xs text-muted-foreground">Week {week}</span>
        {vibe && <VibePill vibe={vibe} />}
      </div>
      {text && <span className="whitespace-pre-wrap wrap-anywhere">{text}</span>}
      {loading && <SkeletonText lines={2} className="w-40" />}
      {state && <span className="text-os-muted">{state}</span>}
    </div>
  );
}

export function GridCellView({
  cell,
  row,
  termId,
  highlightMissing,
  isCurrent,
  onOpenNote,
  menteeName = row.mentee?.firstName,
}: {
  cell: GridCell;
  row: GridMenteeRow;
  termId: string;
  highlightMissing: boolean;
  isCurrent: boolean;
  onOpenNote: (noteId: string, anchor?: DOMRect) => void;
  /** Names the cell for screen readers, so a column of mentees' weeks reads apart. */
  menteeName?: string;
}) {
  const [busy, setBusy] = useState(false);
  // The hover preview steps aside from the moment a cell is pressed until the
  // note card it opened is gone, so a preview never sits on top of a note.
  const [pressed, setPressed] = useState(false);
  const noteOpen = useAnyNoteOpen();
  const who = menteeName ? `${menteeName}, week ${cell.week}` : `Week ${cell.week}`;

  // On touch the hit area grows to 44px tall and into the gaps, not onto the next week.
  const base =
    "relative inline-flex h-6 w-6 items-center justify-center rounded-full text-xs transition touch:before:absolute touch:before:-inset-x-[3px] touch:before:-inset-y-[10px] touch:before:content-['']";
  // The week number rides faintly inside its circle; currentWeek reads heavier.
  const num = (
    <span aria-hidden className={cn("leading-none", isCurrent && "font-semibold")}>
      {cell.week}
    </span>
  );

  // Submitted, but the viewer can't open it: the dot only.
  if (cell.state === "submitted" && cell.canOpen === false) {
    return (
      <span className={`${base} ${cell.vibe ? `${VIBE_META[cell.vibe].dot} font-semibold text-card` : UNFILLED}`}>
        {num}
        <span className="sr-only">{who}, note written</span>
      </span>
    );
  }

  // Submitted: open the existing note, colored by its vibe.
  if (cell.state === "submitted") {
    // A started note with no rating still reads as "not filled in": the same
    // grey outline as a missed week.
    const cls = cell.vibe
      ? `${VIBE_META[cell.vibe].dot} font-semibold text-card`
      : UNFILLED;
    return (
      <Tooltip variant="rich" className={POPUP} disabled={pressed || noteOpen} content={<NotePreview noteId={cell.noteId ?? ""} week={cell.week} vibe={cell.vibe} />}>
        {/* A real link (new tab / copy address still work); a plain click opens
            the overlay instead of navigating. */}
        <a
          href={`/mentorship/notes/${cell.noteId}`}
          onClick={(e) => {
            if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button !== 0) return;
            e.preventDefault();
            setPressed(true);
            if (cell.noteId) onOpenNote(cell.noteId, e.currentTarget.getBoundingClientRect());
          }}
          data-note-id={cell.noteId}
          onPointerLeave={() => setPressed(false)}
          onBlur={() => setPressed(false)}
          onPointerEnter={() => prefetchRow(row)}
          aria-label={`${who}, ${cell.vibe ? VIBE_META[cell.vibe].label : "not filled in"}, open note`}
          className={`${base} ${cls} hover:ring-2 hover:ring-offset-1 hover:ring-border`}
        >
          {num}
        </a>
      </Tooltip>
    );
  }

  // No note yet. Missing weeks read red only under oversight; otherwise the gap
  // is a neutral, still-actionable slot.
  const missing = cell.state === "missing";
  // A missed week is the grey outline; an upcoming one is fainter. Only the
  // mentor, who can start the note, sees an upcoming week as a dashed add slot.
  const style = missing ? UNFILLED : "border border-border text-os-muted opacity-60";

  // A non-mentor viewer has nothing to open.
  if (!cell.canCreate) {
    return (
      <Tooltip
        content={`Week ${cell.week}, ${missing ? "no note written yet" : "not yet due"}`}
      >
        <span className={`${base} ${style}`}>
          {num}
        </span>
      </Tooltip>
    );
  }

  // The mentor: clicking opens the week's note, creating it if needed.
  async function openNote(e: MouseEvent<HTMLButtonElement>) {
    if (busy) return;
    const anchor = e.currentTarget.getBoundingClientRect();
    setBusy(true);
    try {
      const res = await fetch("/api/mentorship/notes", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          menteeId: row.menteeId,
          projectId: row.projectId,
          termId,
          domainId: row.domainId,
          weekOf: cell.weekOfIso,
        }),
      });
      if (!res.ok) throw new Error(`create failed: ${res.status}`);
      const { id } = (await res.json()) as { id: string };
      onOpenNote(id, anchor);
    } catch {
      // fall through to re-enable the button
    }
    setBusy(false);
  }

  return (
    <Tooltip content={`Week ${cell.week}: open or start this week's note`}>
      <button
        type="button"
        onClick={openNote}
        disabled={busy}
        aria-label={menteeName ? `Write ${menteeName}'s week ${cell.week} note` : `Write the week ${cell.week} note`}
        className={cn("group hover:bg-muted/60", base, missing ? UNFILLED : "border border-dashed border-border text-os-muted")}
      >
        <span aria-hidden className="group-hover:hidden">{num}</span>
        <Plus className="hidden size-icon-sm text-foreground group-hover:block" aria-hidden />
      </button>
    </Tooltip>
  );
}
