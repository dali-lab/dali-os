import { useEffect, useMemo, useState, type ReactNode } from "react";
import { Link, useFetcher, useRevalidator } from "react-router";
import { CalendarDays, Frown, Lock, Meh, Smile, X } from "lucide-react";
import { Avatar } from "~/components/ui/Avatar";
import { Button } from "~/components/ui/Button";
import { Pill } from "~/components/ui/Pill";
import { SegmentedTabButtons } from "~/components/ui/SegmentedTabs";
import { useOsChrome } from "~/components/os-chrome";
import { Checkbox } from "~/components/ui/Checkbox";
import { Popover, Select } from "~/components/ui/floating";
import { DocEditor } from "~/components/doc/DocEditor";
import { pageDocName } from "~/collab/roomName";
import { cn } from "~/lib/cn";
import { CARD_PRESSABLE, TEXT_ACTION } from "./profile-styles";
import { GridCellView } from "~/mentorship/components/MentorGrid";
import { MentorNoteOverlay } from "~/mentorship/components/MentorNoteOverlay";
import { formatOneOnOne, type OneOnOne } from "~/mentorship/lib/one-on-one";
import { VIBE_META, type Vibe } from "~/mentorship/lib/vibe";
import type { GridCell, GridMenteeRow } from "~/mentorship/lib/mentor-grid.server";
import type { PairGoal } from "~/mentorship/lib/pair-details.server";
import type {
  CurrentPairing,
  MentorshipNoteRow,
  PastPairing,
  ProfileMentorship,
} from "~/members/lib/profile-mentorship.server";

const CARD = "rounded-os-card bg-os-card";
const WELL = "rounded-os-item bg-os-well";
const CHECKIN_CELLS =
  "grid w-fit grid-cols-5 gap-1.5 sm:flex sm:w-auto sm:min-w-0 sm:flex-1 sm:items-center sm:justify-between sm:gap-1";
const EYEBROW = "text-xs font-semibold uppercase tracking-widest text-os-grey";
const CARD_TITLE = "font-heading text-base font-semibold text-foreground";
const NAME = "font-semibold text-foreground";

export function ProfileMentorshipTab({
  data,
  memberFirstName,
  collabToken,
  userName,
}: {
  data: ProfileMentorship;
  memberFirstName: string;
  collabToken: string | null;
  userName: string;
}) {
  const term = data.termCode ?? "This term";
  if (data.mode === "self") {
    return (
      data.mentees.length > 0 ? (
        <SelfMentor data={data} collabToken={collabToken} userName={userName} />
      ) : data.mentor ? (
        <SelfMentee pairing={data.mentor} term={term} collabToken={collabToken} userName={userName} />
      ) : null
    );
  }
  if (data.mode === "admin") {
    return (
      data.mentees.length > 0 ? (
        <AdminMentor data={data} term={term} />
      ) : data.mentor ? (
        <AdminMentee data={data} pairing={data.mentor} term={term} />
      ) : null
    );
  }
  return (
    <>
      {(data.mentor || data.pastMentors.length > 0) && (
        <PublicMentee pairing={data.mentor} past={data.pastMentors} memberFirstName={memberFirstName} />
      )}
      {(data.mentees.length > 0 || data.pastMentees.length > 0) && (
        <PublicMentor mentees={data.mentees} past={data.pastMentees} term={term} />
      )}
    </>
  );
}

// ─── Shared pieces ────────────────────────────────────────────────────────────

/** The viewer's own zone, known only in the browser. */
function useViewerZone() {
  const [zone, setZone] = useState<string | null>(null);
  useEffect(() => setZone(Intl.DateTimeFormat().resolvedOptions().timeZone), []);
  return zone;
}

function OneOnOnePill({ slot, compact = false }: { slot: OneOnOne; compact?: boolean }) {
  const when = formatOneOnOne(slot, useViewerZone());
  return (
    <Pill tone="warning" size={compact ? "sm" : "md"}>
      <CalendarDays className="size-3.5" aria-hidden />
      {compact ? when : `Next 1:1 · ${when}`}
    </Pill>
  );
}

const DAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
const TIMES = Array.from({ length: 31 }, (_, i) => 7 * 60 + i * 30);

function timeLabel(minute: number) {
  return formatOneOnOne({ weekday: 0, minute, timeZone: "UTC" }).slice(5);
}

function useDetails(pairId: string) {
  const fetcher = useFetcher();
  const send = (body: Record<string, unknown>) =>
    fetcher.submit(body as never, {
      method: "post",
      action: `/api/mentorship/pairs/${pairId}/details`,
      encType: "application/json",
    });
  return { send, busy: fetcher.state !== "idle" };
}

function RescheduleButton({ pairId, slot }: { pairId: string; slot: OneOnOne | null }) {
  const { send } = useDetails(pairId);
  const [day, setDay] = useState(String(slot?.weekday ?? 4));
  const [minute, setMinute] = useState(String(slot?.minute ?? 16 * 60));
  return (
    <Popover
      align="right"
      ariaLabel="Set your 1:1 time"
      trigger={
        <button type="button" className={cn("text-[13px]", TEXT_ACTION)}>
          {slot ? "Reschedule" : "Set a 1:1 time"}
        </button>
      }
    >
      {(close) => (
        <div className="flex min-w-[240px] flex-col gap-3 p-1">
          <span className="text-sm font-semibold text-foreground">Weekly 1:1</span>
          <Select ariaLabel="Day" value={day} onChange={setDay} options={DAYS.map((d, i) => ({ value: String(i), label: d }))} />
          <Select
            ariaLabel="Time"
            value={minute}
            onChange={setMinute}
            options={TIMES.map((m) => ({ value: String(m), label: timeLabel(m) }))}
          />
          <div className="flex justify-end gap-2">
            {slot && (
              <Button
                variant="ghost"
                size="xs"
                onClick={() => {
                  send({ intent: "set-one-on-one", weekday: null });
                  close();
                }}
              >
                Clear
              </Button>
            )}
            <Button
              size="xs"
              onClick={() => {
                send({
                  intent: "set-one-on-one",
                  weekday: Number(day),
                  minute: Number(minute),
                  timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone,
                });
                close();
              }}
            >
              Save
            </Button>
          </div>
        </div>
      )}
    </Popover>
  );
}

function VibeFace({ vibe }: { vibe: Vibe | null }) {
  const Icon = vibe === "Bad" ? Frown : vibe === "Ok" || !vibe ? Meh : Smile;
  return <Icon aria-hidden className={cn("size-5 shrink-0", vibe ? VIBE_META[vibe].ink : "text-os-muted")} />;
}

function shortDate(iso: string) {
  return new Date(iso).toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "UTC" });
}

/** The notes behind a pairing's written weeks, newest first — the same weeks
 *  the check-in cells show as written, so the two always agree. */
export function notesForCells(row: GridMenteeRow | null, notes: MentorshipNoteRow[]) {
  const text = new Map(notes.map((n) => [n.id, n.text]));
  return (row?.cells ?? [])
    .filter((c) => c.state === "submitted" && c.noteId)
    .reverse()
    .map((c) => ({ id: c.noteId!, week: c.week, weekOfIso: c.weekOfIso, vibe: c.vibe, text: text.get(c.noteId!) ?? "" }));
}

function NotesList({ row, notes, onOpen }: { row: GridMenteeRow | null; notes: MentorshipNoteRow[]; onOpen: (id: string) => void }) {
  const rows = notesForCells(row, notes);
  if (rows.length === 0) return <p className="py-4 text-sm text-os-muted">No notes yet this term.</p>;
  return (
    <ul>
      {rows.map((n) => (
        <li key={n.id} className="border-t border-os-container first:border-t-0">
          <button
            type="button"
            onClick={() => onOpen(n.id)}
            aria-label={`Week ${n.week}${n.vibe ? `, ${VIBE_META[n.vibe].label}` : ""}`}
            className={cn("-mx-2 flex w-[calc(100%+1rem)] items-start gap-3 rounded-os-item px-2 py-3 text-left hover:bg-os-hover", CARD_PRESSABLE)}
          >
            <VibeFace vibe={n.vibe} />
            <span className="flex min-w-0 flex-1 flex-col gap-0.5">
              <span className="text-sm text-foreground">Week {n.week}</span>
              {n.text && <span className="text-sm text-os-grey">{n.text}</span>}
            </span>
          </button>
        </li>
      ))}
    </ul>
  );
}

/** Opens a pairing's notes over the tab, with the 27c week arrows. */
function useNoteOverlay(rows: Array<GridMenteeRow | null>) {
  const [openId, setOpenId] = useState<string | null>(null);
  const written = useMemo(() => {
    const row = rows.find((r) => r?.cells.some((c) => c.noteId === openId));
    return row?.cells.filter((c) => c.noteId) ?? [];
  }, [rows, openId]);
  const at = written.findIndex((c) => c.noteId === openId);
  const step = (c: GridCell | undefined) => (c?.noteId ? { label: `Week ${c.week}`, onClick: () => setOpenId(c.noteId) } : null);
  const overlay = (
    <MentorNoteOverlay
      noteId={openId}
      onClose={() => setOpenId(null)}
      prev={at > 0 ? step(written[at - 1]) : null}
      next={at >= 0 ? step(written[at + 1]) : null}
    />
  );
  return { open: setOpenId, overlay };
}

function MenteeToggle({
  mentees,
  activeId,
  onChange,
}: {
  mentees: CurrentPairing[];
  activeId: string;
  onChange: (pairId: string) => void;
}) {
  return (
    <SegmentedTabButtons
      label="Mentees"
      size="toolbar"
      items={mentees.map((m) => ({
        label: m.person.firstName,
        active: m.pairId === activeId,
        onClick: () => onChange(m.pairId),
      }))}
    />
  );
}

function Goals({
  pairId,
  goals,
  canAdd,
  title,
}: {
  pairId: string;
  goals: PairGoal[];
  canAdd: boolean;
  title: ReactNode;
}) {
  const { send } = useDetails(pairId);
  const [text, setText] = useState("");
  return (
    <div className="flex flex-col gap-3.5">
      {title}
      <ul className="flex flex-col">
        {goals.map((g, i) => (
          <li
            key={g.id}
            className={cn("group flex items-center gap-3 py-3", i < goals.length - 1 && "border-b border-os-container")}
          >
            <Checkbox
              tone="os"
              aria-label={g.text}
              checked={!!g.doneAt}
              onChange={() => send({ intent: "set-goal-done", goalId: g.id, done: !g.doneAt })}
              className="shrink-0 [&>span]:mt-0"
            />
            <span className={cn("min-w-0 flex-1 wrap-anywhere text-sm leading-5", g.doneAt ? "text-os-grey line-through" : "text-foreground")}>
              {g.text}
            </span>
            {g.doneAt && <span className="shrink-0 text-xs text-os-grey tabular-nums">{shortDate(g.doneAt)}</span>}
            <button
              type="button"
              aria-label={`Remove ${g.text}`}
              onClick={() => send({ intent: "delete-goal", goalId: g.id })}
              className="text-os-muted opacity-0 transition-opacity hover:text-foreground focus:opacity-100 group-hover:opacity-100 touch:-m-[14px] touch:p-[14px] touch:opacity-100"
            >
              <X className="size-4" aria-hidden />
            </button>
          </li>
        ))}
        {canAdd && (
          <li className="-mx-2 flex items-center gap-3 rounded-os-item px-2 py-3 transition-colors focus-within:bg-os-hover">
            <span aria-hidden className="size-4 shrink-0 rounded border border-border bg-background" />
            <input
              aria-label="New goal"
              value={text}
              maxLength={200}
              onChange={(e) => setText(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter" && text.trim()) {
                  e.preventDefault();
                  send({ intent: "add-goal", text });
                  setText("");
                }
                if (e.key === "Escape") setText("");
              }}
              placeholder="Add a goal"
              style={{ backgroundColor: "transparent" }}
              className="min-w-0 flex-1 appearance-none rounded-none border-0 p-0 text-sm leading-5 text-foreground shadow-none outline-none ring-0 placeholder:text-os-muted"
            />
          </li>
        )}
        {!canAdd && goals.length === 0 && <li className="py-2 text-sm text-os-muted">No goals yet.</li>}
      </ul>
    </div>
  );
}

function Notepad({
  pairId,
  pageId,
  collabToken,
  userName,
  withName,
}: {
  pairId: string;
  pageId: string | null;
  collabToken: string | null;
  userName: string;
  /** Who the notes are with, to name the editor for screen readers. */
  withName: string;
}) {
  const fetcher = useFetcher<{ pageId?: string }>();
  const { revalidate } = useRevalidator();
  const { submit } = fetcher;
  useEffect(() => {
    if (pageId) return;
    submit({ intent: "ensure-notepad" } as never, {
      method: "post",
      action: `/api/mentorship/pairs/${pairId}/details`,
      encType: "application/json",
    });
  }, [pageId, pairId, submit]);
  const id = pageId ?? fetcher.data?.pageId ?? null;
  useEffect(() => {
    if (!pageId && fetcher.data?.pageId) revalidate();
  }, [pageId, fetcher.data?.pageId, revalidate]);
  if (!id || !collabToken) return <p className="text-sm text-os-muted">Opening your notepad…</p>;
  return (
    <DocEditor
      key={id}
      features="notes"
      density="compact"
      collab={{ documentName: pageDocName(id), token: collabToken, userName }}
      placeholder="Type a note…"
      ariaLabel={`Notes with ${withName}`}
      className="dali-doc--flush min-h-24 text-sm"
    />
  );
}

// ─── Self: as mentee (board 27) ──────────────────────────────────────────────

function SelfMentee({
  pairing,
  term,
  collabToken,
  userName,
}: {
  pairing: CurrentPairing;
  term: string;
  collabToken: string | null;
  userName: string;
}) {
  const mentor = pairing.person;
  return (
    <div className="flex flex-col gap-4">
      <section className={cn(CARD, "flex flex-wrap items-center gap-x-5 gap-y-4 p-5")}>
        <Avatar name={mentor.name} photoUrl={mentor.photoUrl} size="xl" className="shrink-0" />
        <div className="flex min-w-32 flex-1 flex-col gap-1">
          <span className={EYEBROW}>Your mentor</span>
          <Link to={`/members/${mentor.id}`} className={cn(NAME, "self-start wrap-anywhere text-lg leading-6 hover:underline")}>
            {mentor.name}
          </Link>
          <span className="text-sm text-os-grey">
            {mentor.role} · {pairing.checkIns} check-in{pairing.checkIns === 1 ? "" : "s"} this term
          </span>
        </div>
        <div className="flex shrink-0 flex-col items-end gap-2">
          {pairing.oneOnOne && <OneOnOnePill slot={pairing.oneOnOne} />}
          <div className="flex gap-3.5">
            <RescheduleButton pairId={pairing.pairId} slot={pairing.oneOnOne} />
            {mentor.slackUrl && (
              <a
                href={mentor.slackUrl}
                target="_blank"
                rel="noreferrer"
                className={cn("text-[13px]", TEXT_ACTION)}
              >
                Message on Slack
              </a>
            )}
          </div>
        </div>
      </section>

      <div className="flex flex-col gap-4 lg:flex-row">
        <section className={cn(CARD, "min-w-0 flex-1 p-5")}>
          <Goals
            pairId={pairing.pairId}
            goals={pairing.goals}
            canAdd
            title={<h3 className={CARD_TITLE}>Your {term} goals</h3>}
          />
        </section>
        <section className={cn(CARD, "flex flex-col gap-3 p-5 lg:w-[44%] lg:shrink-0")}>
          <h3 className={CARD_TITLE}>Notes</h3>
          <Notepad pairId={pairing.pairId} pageId={pairing.sharedPageId} collabToken={collabToken} userName={userName} withName={mentor.firstName} />
        </section>
      </div>

      <p className="flex items-center gap-2 px-2 text-[13px] text-os-grey">
        <Lock className="size-3.5" aria-hidden />
        Notes from your 1:1s are shared between {mentor.firstName} and Core only.
      </p>
    </div>
  );
}

// ─── Self: as mentor (boards 27b, 27c) ───────────────────────────────────────

/** One row per mentee: who they are, then their week cells. The mentor's own
 *  view and Core's view of a mentor share it. */
function MenteeRows({
  data,
  title,
  onOpenNote,
  highlightMissing,
  showOneOnOne = false,
}: {
  data: ProfileMentorship;
  title: string;
  onOpenNote: (noteId: string) => void;
  highlightMissing: boolean;
  showOneOnOne?: boolean;
}) {
  return (
    <section className={cn(CARD, "flex flex-col px-5 pb-2 pt-5")}>
      <div className="flex items-baseline justify-between pb-2">
        <h3 className={CARD_TITLE}>{title}</h3>
        {data.currentWeek != null && data.weekCount > 0 && (
          <span className="text-sm text-os-grey tabular-nums">
            Week {data.currentWeek} of {data.weekCount}
          </span>
        )}
      </div>
      {data.mentees.map((m, i) => (
        <div
          key={m.pairId}
          className={cn("flex flex-col gap-3 py-3 sm:flex-row sm:items-center sm:gap-4", i < data.mentees.length - 1 && "border-b border-os-container")}
        >
          <div className="flex min-w-0 items-center gap-3 sm:w-[180px] sm:shrink-0 2xl:w-[220px]">
            <Avatar name={m.person.name} photoUrl={m.person.photoUrl} size="md" className="shrink-0" />
            <div className="flex min-w-0 flex-col items-start">
              <Link to={`/members/${m.person.id}`} title={m.person.name} className={cn(NAME, "max-w-full truncate text-sm hover:underline")}>
                {m.person.name}
              </Link>
              <span className="text-sm text-os-grey">{m.person.role}</span>
              {showOneOnOne && m.oneOnOne && (
                <span className="pt-1">
                  <OneOnOnePill slot={m.oneOnOne} compact />
                </span>
              )}
            </div>
          </div>
          <div className={CHECKIN_CELLS}>
            {m.row?.cells.map((c) => (
              <GridCellView
                key={c.week}
                cell={c}
                row={m.row!}
                termId={data.termId!}
                highlightMissing={highlightMissing}
                isCurrent={c.week === data.currentWeek}
                onOpenNote={onOpenNote}
              />
            ))}
          </div>
        </div>
      ))}
    </section>
  );
}

function SelfMentor({
  data,
  collabToken,
  userName,
}: {
  data: ProfileMentorship;
  collabToken: string | null;
  userName: string;
}) {
  const [activeId, setActiveId] = useState(data.mentees[0].pairId);
  const active = data.mentees.find((m) => m.pairId === activeId) ?? data.mentees[0];
  const { open, overlay } = useNoteOverlay(data.mentees.map((m) => m.row));
  return (
    <div className="flex flex-col gap-4">
      {overlay}
      <MenteeRows data={data} title="Your mentees" onOpenNote={open} highlightMissing={false} />
      {data.mentees.length > 1 && <MenteeToggle mentees={data.mentees} activeId={active.pairId} onChange={setActiveId} />}
      <div className="flex flex-col gap-4 lg:flex-row">
        <section className={cn(CARD, "min-w-0 flex-1 p-5")}>
          <Goals
            pairId={active.pairId}
            goals={active.goals}
            canAdd
            title={<h3 className={CARD_TITLE}>{active.person.firstName}&apos;s goals</h3>}
          />
        </section>
        <section className={cn(CARD, "flex flex-col gap-3 p-5 lg:w-[44%] lg:shrink-0")}>
          <h3 className={CARD_TITLE}>Notes</h3>
          <Notepad pairId={active.pairId} pageId={active.sharedPageId} collabToken={collabToken} userName={userName} withName={active.person.firstName} />
        </section>
      </div>
    </div>
  );
}

// ─── Admin (boards 21e, 21g) ─────────────────────────────────────────────────

function CheckInsHeader({ term, right }: { term: string; right: ReactNode }) {
  return (
    <div className="flex items-baseline justify-between">
      <h3 className={CARD_TITLE}>{term} check-ins</h3>
      <span className="text-sm text-os-grey tabular-nums">{right}</span>
    </div>
  );
}

function AdminMentee({ data, pairing, term }: { data: ProfileMentorship; pairing: CurrentPairing; term: string }) {
  const { open, overlay } = useNoteOverlay([pairing.row]);
  const cells = pairing.row?.cells ?? [];
  return (
    <div className="flex flex-col gap-4 lg:min-h-[360px] lg:flex-1">
      {overlay}
      <div className="flex shrink-0 flex-col gap-4 xl:flex-row">
        <section className={cn(CARD, "flex flex-1 flex-col gap-3 p-5")}>
          <h3 className={CARD_TITLE}>Mentor</h3>
          <div className="flex items-center gap-3.5">
            <Avatar name={pairing.person.name} photoUrl={pairing.person.photoUrl} size="xl" className="shrink-0" />
            <div className="flex min-w-0 flex-col">
              <Link to={`/members/${pairing.person.id}`} className={cn(NAME, "wrap-anywhere text-base")}>
                {pairing.person.name}
              </Link>
              <span className="text-sm text-os-grey">{pairing.person.role}</span>
            </div>
          </div>
          {pairing.oneOnOne && <OneOnOnePill slot={pairing.oneOnOne} />}
        </section>
        <section className={cn(CARD, "flex flex-1 flex-col gap-3 p-5")}>
          <h3 className={CARD_TITLE}>{term} check-ins</h3>
          <div className={CHECKIN_CELLS}>
            {pairing.row &&
              cells.map((c) => (
                <GridCellView
                  key={c.week}
                  cell={c}
                  row={pairing.row!}
                  termId={data.termId!}
                  highlightMissing
                  isCurrent={c.week === data.currentWeek}
                  onOpenNote={open}
                />
              ))}
          </div>
        </section>
      </div>
      <section className={cn(CARD, "flex flex-col gap-1 p-5 no-scrollbar os-scroll-fade overscroll-none lg:min-h-0 lg:flex-1 lg:overflow-y-auto")}>
        <NotesList row={pairing.row} notes={pairing.notes} onOpen={open} />
      </section>
    </div>
  );
}

function AdminMentor({ data, term }: { data: ProfileMentorship; term: string }) {
  const [activeId, setActiveId] = useState(data.mentees[0].pairId);
  const active = data.mentees.find((m) => m.pairId === activeId) ?? data.mentees[0];
  const { open, overlay } = useNoteOverlay(data.mentees.map((m) => m.row));
  return (
    <div className="flex flex-col gap-4 lg:min-h-[360px] lg:flex-1">
      {overlay}
      <div className="flex shrink-0 flex-col gap-4 xl:flex-row">
        <section className={cn(CARD, "flex flex-1 flex-col gap-3 p-5")}>
          <h3 className={CARD_TITLE}>Mentees</h3>
          {data.mentees.map((m) => (
            <div key={m.pairId} className="flex items-center gap-3">
              <Avatar name={m.person.name} photoUrl={m.person.photoUrl} size="lg" className="shrink-0" />
              <div className="flex min-w-0 flex-1 flex-col">
                <Link to={`/members/${m.person.id}`} className={cn(NAME, "truncate text-sm")}>
                  {m.person.name}
                </Link>
                <span className="text-sm text-os-grey">{m.person.role}</span>
              </div>
              {m.oneOnOne && <OneOnOnePill slot={m.oneOnOne} compact />}
            </div>
          ))}
        </section>
        <section className={cn(CARD, "flex flex-1 flex-col gap-3 p-5")}>
          <CheckInsHeader term={term} right={data.currentWeek != null ? `Week ${data.currentWeek} of ${data.weekCount}` : ""} />
          <div className="flex flex-col gap-3">
            {data.mentees.map((m) => (
              <div key={m.pairId} className="flex items-center gap-2.5">
                <Avatar name={m.person.name} photoUrl={m.person.photoUrl} size="compact" className="shrink-0" />
                <div className={CHECKIN_CELLS}>
                  {m.row?.cells.map((c) => (
                    <GridCellView
                      key={c.week}
                      cell={c}
                      row={m.row!}
                      termId={data.termId!}
                      highlightMissing
                      isCurrent={c.week === data.currentWeek}
                      onOpenNote={open}
                    />
                  ))}
                </div>
              </div>
            ))}
          </div>
        </section>
      </div>
      <section className={cn(CARD, "flex flex-col gap-1 p-5 no-scrollbar os-scroll-fade overscroll-none lg:min-h-0 lg:flex-1 lg:overflow-y-auto")}>
        <div className="flex items-center gap-4 pb-3">
          <MenteeToggle mentees={data.mentees} activeId={active.pairId} onChange={setActiveId} />
        </div>
        <NotesList row={active.row} notes={active.notes} onOpen={open} />
      </section>
    </div>
  );
}

// ─── Public (boards 24, 24b) ─────────────────────────────────────────────────

function PastList({ title, past }: { title: string; past: PastPairing[] }) {
  if (past.length === 0) return null;
  return (
    <section className="flex flex-col gap-1 px-2 py-1">
      <span className={cn(EYEBROW, "pb-1.5")}>{title}</span>
      {past.map((p, i) => (
        <div
          key={`${p.person.id}-${p.termCode}`}
          className={cn("flex items-center gap-3 py-2.5", i < past.length - 1 && "border-b border-os-container")}
        >
          <Avatar name={p.person.name} photoUrl={p.person.photoUrl} size="sm" className="shrink-0" />
          <Link to={`/members/${p.person.id}`} className="min-w-0 wrap-anywhere text-sm font-medium text-foreground hover:underline">
            {p.person.name}
          </Link>
          <span className="min-w-0 flex-1 truncate text-sm text-os-grey">
            {p.person.role} · {p.projectName}
          </span>
          <span className="text-sm text-os-grey">{p.termCode}</span>
        </div>
      ))}
    </section>
  );
}

function PublicMentee({
  pairing,
  past,
  memberFirstName,
}: {
  pairing: CurrentPairing | null;
  past: PastPairing[];
  memberFirstName: string;
}) {
  return (
    <div className="flex flex-col gap-4">
      {pairing && (
        <section className={cn(CARD, "flex items-center gap-5 p-5")}>
          <Avatar name={pairing.person.name} photoUrl={pairing.person.photoUrl} size="xl" className="shrink-0" />
          <div className="flex min-w-0 flex-1 flex-col gap-1">
            <span className={EYEBROW}>Current mentor</span>
            <Link to={`/members/${pairing.person.id}`} className={cn(NAME, "wrap-anywhere text-lg leading-6")}>
              {pairing.person.name}
            </Link>
            <span className="text-sm text-os-grey">
              {pairing.person.role} · Mentoring {memberFirstName} since {pairing.sinceTermCode}
            </span>
          </div>
        </section>
      )}
      <PastList title="Past mentors" past={past} />
    </div>
  );
}

function PublicMentor({ mentees, past, term }: { mentees: CurrentPairing[]; past: PastPairing[]; term: string }) {
  return (
    <div className="flex flex-col gap-4">
      {mentees.length > 0 && (
        <section className={cn(CARD, "flex flex-col gap-4 p-5")}>
          <h3 className={CARD_TITLE}>Current mentees · {term}</h3>
          <div className="grid grid-cols-[minmax(0,1fr)] gap-4 sm:grid-cols-[repeat(2,minmax(0,1fr))]">
            {mentees.map((m) => (
              <Link
                key={m.pairId}
                to={`/members/${m.person.id}`}
                className={cn(WELL, "flex items-center gap-3.5 px-4 py-3.5 hover:bg-os-hover", CARD_PRESSABLE)}
              >
                <Avatar name={m.person.name} photoUrl={m.person.photoUrl} size="xl" className="shrink-0" />
                <span className="flex min-w-0 flex-col">
                  <span className={cn(NAME, "wrap-anywhere text-base")}>{m.person.name}</span>
                  <span className="truncate text-sm text-os-grey">
                    {m.person.role} · on {m.projectName}
                  </span>
                </span>
              </Link>
            ))}
          </div>
        </section>
      )}
      <PastList title="Past mentees" past={past} />
    </div>
  );
}
