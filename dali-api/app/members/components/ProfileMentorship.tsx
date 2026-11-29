import { useEffect, useMemo, useState, type ReactNode } from "react";
import { Link, useFetcher, useRevalidator } from "react-router";
import { CalendarDays, Frown, Lock, Meh, Smile, X } from "lucide-react";
import { Avatar } from "~/components/ui/Avatar";
import { Popover, Select } from "~/components/ui/floating";
import { DocEditor } from "~/components/doc/DocEditor";
import { pageDocName } from "~/collab/roomName";
import { cn } from "~/lib/cn";
import { GridCellView } from "~/mentorship/components/MentorGrid";
import { MentorNoteOverlay } from "~/mentorship/components/MentorNoteOverlay";
import { isUnfilled } from "~/mentorship/lib/grid-cell";
import { formatOneOnOne, type OneOnOne } from "~/mentorship/lib/one-on-one";
import type { Vibe } from "~/mentorship/lib/vibe";
import type { GridCell, GridMenteeRow } from "~/mentorship/lib/mentor-grid.server";
import type { PairGoal } from "~/mentorship/lib/pair-details.server";
import type {
  CurrentPairing,
  MentorshipNoteRow,
  PastPairing,
  ProfileMentorship,
} from "~/members/lib/profile-mentorship.server";

const CARD = "rounded-3xl bg-os-bg";
const EYEBROW = "text-[13px] font-extrabold uppercase leading-4 tracking-[0.12em] text-os-grey";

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
      <>
        {data.mentor && <SelfMentee pairing={data.mentor} term={term} collabToken={collabToken} userName={userName} />}
        {data.mentees.length > 0 && (
          <SelfMentor data={data} term={term} collabToken={collabToken} userName={userName} />
        )}
      </>
    );
  }
  if (data.mode === "admin") {
    return (
      <>
        {data.mentor && <AdminMentee data={data} pairing={data.mentor} term={term} />}
        {data.mentees.length > 0 && <AdminMentor data={data} term={term} />}
      </>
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

function OneOnOnePill({ slot, compact = false }: { slot: OneOnOne; compact?: boolean }) {
  return (
    <span
      className={cn(
        "inline-flex items-center rounded-2xl bg-os-amber/15 font-bold text-os-amber",
        compact ? "gap-1.5 rounded-xl px-2.5 py-1.5 text-xs" : "gap-2.5 px-3.5 py-3 text-sm",
      )}
    >
      <CalendarDays className={compact ? "size-3.5" : "size-[18px]"} aria-hidden />
      {compact ? formatOneOnOne(slot) : `Next 1:1 · ${formatOneOnOne(slot)}`}
    </span>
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
        <button type="button" className="text-[13px] font-semibold text-os-accent underline underline-offset-2">
          {slot ? "Reschedule" : "Set a 1:1 time"}
        </button>
      }
    >
      {(close) => (
        <div className="flex min-w-[240px] flex-col gap-3 p-1">
          <span className="text-sm font-bold text-foreground">Weekly 1:1</span>
          <Select ariaLabel="Day" value={day} onChange={setDay} options={DAYS.map((d, i) => ({ value: String(i), label: d }))} />
          <Select
            ariaLabel="Time"
            value={minute}
            onChange={setMinute}
            options={TIMES.map((m) => ({ value: String(m), label: timeLabel(m) }))}
          />
          <div className="flex justify-end gap-2">
            {slot && (
              <button
                type="button"
                className="px-2 text-[13px] font-semibold text-os-grey hover:text-foreground"
                onClick={() => {
                  send({ intent: "set-one-on-one", weekday: null });
                  close();
                }}
              >
                Clear
              </button>
            )}
            <button
              type="button"
              className="rounded-full bg-foreground px-3.5 py-1.5 text-[13px] font-bold text-os-bg"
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
            </button>
          </div>
        </div>
      )}
    </Popover>
  );
}

function VibeFace({ vibe, size = "md" }: { vibe: Vibe | null; size?: "md" | "lg" }) {
  const Icon = vibe === "Bad" ? Frown : vibe === "Ok" || !vibe ? Meh : Smile;
  const tone =
    vibe === "Bad"
      ? "bg-os-red/15 text-os-red"
      : vibe === "Ok"
        ? "bg-os-amber/15 text-os-amber"
        : vibe === "Good"
          ? "bg-os-green/15 text-os-green"
          : "bg-os-card text-os-muted";
  return (
    <span
      aria-hidden
      className={cn("flex shrink-0 items-center justify-center rounded-full", size === "lg" ? "size-12" : "size-11", tone)}
    >
      <Icon className="size-6" strokeWidth={1.8} />
    </span>
  );
}

function noteDate(iso: string) {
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
  if (rows.length === 0) return <p className="py-4 text-sm italic text-os-muted">No notes yet this term.</p>;
  return (
    <ul>
      {rows.map((n) => (
        <li key={n.id} className="border-t border-os-container/60">
          <button type="button" onClick={() => onOpen(n.id)} className="flex w-full gap-3.5 py-3 text-left">
            <VibeFace vibe={n.vibe} />
            <span className="flex min-w-0 flex-1 flex-col gap-2">
              <span className="text-[15px] font-extrabold leading-5 text-foreground">
                Week {n.week} <span className="font-semibold text-os-grey">· {noteDate(n.weekOfIso)}</span>
              </span>
              <span className={cn("text-sm leading-5", n.text ? "text-foreground/85" : "italic text-os-muted")}>
                {n.text || "Nothing written yet"}
              </span>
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
    <div role="tablist" aria-label="Mentees" className="flex w-fit gap-0.5 rounded-full bg-os-card p-1">
      {mentees.map((m) => {
        const active = m.pairId === activeId;
        const due = m.row?.cells.some(isUnfilled);
        return (
          <button
            key={m.pairId}
            type="button"
            role="tab"
            aria-selected={active}
            onClick={() => onChange(m.pairId)}
            className={cn(
              "flex items-center gap-2 rounded-full py-1.5 pl-1.5 pr-3.5 text-sm leading-[18px]",
              active ? "bg-os-bg font-extrabold text-foreground shadow-[0_1px_2px_var(--color-os-shadow)]" : "font-semibold text-os-grey",
            )}
          >
            <Avatar name={m.person.name} photoUrl={m.person.photoUrl} size="compact" />
            {m.person.firstName}
            {due && <span aria-label="Note due" className="size-[7px] rounded-full bg-os-red" />}
          </button>
        );
      })}
    </div>
  );
}

function Goals({
  pairId,
  goals,
  canAdd,
  title,
  hint,
}: {
  pairId: string;
  goals: PairGoal[];
  canAdd: boolean;
  title: ReactNode;
  hint?: ReactNode;
}) {
  const { send } = useDetails(pairId);
  const [adding, setAdding] = useState(false);
  const [text, setText] = useState("");
  return (
    <div className="flex flex-col gap-3.5">
      <div className="flex items-center justify-between gap-3">
        {title}
        {canAdd && (
          <button type="button" onClick={() => setAdding(true)} className="text-[13px] font-bold text-os-accent hover:underline">
            + Add goal
          </button>
        )}
      </div>
      {hint}
      <ul className="flex flex-col">
        {goals.map((g, i) => (
          <li
            key={g.id}
            className={cn("group flex items-center gap-3 py-3", i < goals.length - 1 && "border-b border-os-container/60")}
          >
            <button
              type="button"
              role="checkbox"
              aria-checked={!!g.doneAt}
              aria-label={g.text}
              onClick={() => send({ intent: "set-goal-done", goalId: g.id, done: !g.doneAt })}
              className={cn(
                "flex size-[22px] shrink-0 items-center justify-center rounded-md",
                g.doneAt ? "bg-os-green text-os-bg" : "border-2 !border-os-container-hi",
              )}
            >
              {g.doneAt && (
                <svg viewBox="0 0 24 24" className="size-3" aria-hidden>
                  <path d="M5 12l5 5 9-10" fill="none" stroke="currentColor" strokeWidth="3" />
                </svg>
              )}
            </button>
            <span className={cn("min-w-0 flex-1 text-[15px] leading-5", g.doneAt ? "text-os-grey line-through" : "text-foreground")}>
              {g.text}
            </span>
            {g.doneAt && <span className="text-xs text-os-grey">{noteDate(g.doneAt)}</span>}
            <button
              type="button"
              aria-label={`Remove ${g.text}`}
              onClick={() => send({ intent: "delete-goal", goalId: g.id })}
              className="text-os-muted opacity-0 transition-opacity hover:text-foreground focus:opacity-100 group-hover:opacity-100"
            >
              <X className="size-4" aria-hidden />
            </button>
          </li>
        ))}
        {goals.length === 0 && !adding && <li className="py-2 text-sm italic text-os-muted">No goals yet.</li>}
        {adding && (
          <li className="py-2">
            <form
              onSubmit={(e) => {
                e.preventDefault();
                if (!text.trim()) return;
                send({ intent: "add-goal", text });
                setText("");
                setAdding(false);
              }}
              className="flex items-center gap-2"
            >
              <input
                autoFocus
                aria-label="New goal"
                value={text}
                maxLength={200}
                onChange={(e) => setText(e.target.value)}
                onKeyDown={(e) => e.key === "Escape" && setAdding(false)}
                placeholder="What do you want to get done?"
                className="min-w-0 flex-1 rounded-lg border border-os-container bg-os-bg px-3 py-2 text-[15px]"
              />
              <button type="submit" className="rounded-full bg-foreground px-3.5 py-1.5 text-[13px] font-bold text-os-bg">
                Add
              </button>
            </form>
          </li>
        )}
      </ul>
    </div>
  );
}

function Notepad({
  pairId,
  pageId,
  collabToken,
  userName,
}: {
  pairId: string;
  pageId: string | null;
  collabToken: string | null;
  userName: string;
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
  if (!id || !collabToken) return <p className="text-sm italic text-os-muted">Opening your notepad…</p>;
  return (
    <DocEditor
      key={id}
      features="notes"
      collab={{ documentName: pageDocName(id), token: collabToken, userName }}
      placeholder="Type a note…"
      className="min-h-[160px] text-[15px] [&_.bn-editor]:!px-0"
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
      <section className={cn(CARD, "flex items-center gap-5 px-6 py-5")}>
        <Avatar name={mentor.name} photoUrl={mentor.photoUrl} size="xl" />
        <div className="flex min-w-0 flex-1 flex-col gap-1">
          <span className={EYEBROW}>Your mentor</span>
          <Link to={`/members/${mentor.id}`} className="text-xl font-extrabold leading-6 text-foreground">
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
                className="text-[13px] font-semibold text-os-accent underline underline-offset-2"
              >
                Message on Slack
              </a>
            )}
          </div>
        </div>
      </section>

      <div className="flex flex-col gap-4 lg:flex-row">
        <section className={cn(CARD, "min-w-0 flex-1 px-6 py-5")}>
          <Goals
            pairId={pairing.pairId}
            goals={pairing.goals}
            canAdd
            title={<h3 className="text-lg font-extrabold leading-6 text-foreground">Your {term} goals</h3>}
            hint={
              <p className="text-[13px] leading-[18px] text-os-grey">
                Set with {mentor.firstName} at your first 1:1. Only you and {mentor.firstName} can see these.
              </p>
            }
          />
        </section>
        <section className={cn(CARD, "flex flex-col gap-3.5 px-6 py-5 lg:w-[44%] lg:shrink-0")}>
          <div className="flex items-center justify-between gap-3">
            <h3 className="text-lg font-extrabold leading-6 text-foreground">Notes</h3>
            <span className="text-xs text-os-grey">Shared with {mentor.firstName}</span>
          </div>
          <Notepad pairId={pairing.pairId} pageId={pairing.sharedPageId} collabToken={collabToken} userName={userName} />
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

function dueWeek(row: GridMenteeRow | null): number | null {
  const missing = row?.cells.filter(isUnfilled) ?? [];
  return missing.length ? missing[missing.length - 1].week : null;
}

function SelfMentor({
  data,
  term,
  collabToken,
  userName,
}: {
  data: ProfileMentorship;
  term: string;
  collabToken: string | null;
  userName: string;
}) {
  const [activeId, setActiveId] = useState(data.mentees[0].pairId);
  const active = data.mentees.find((m) => m.pairId === activeId) ?? data.mentees[0];
  const { open, overlay } = useNoteOverlay(data.mentees.map((m) => m.row));
  return (
    <div className="flex flex-col gap-4">
      {overlay}
      <section className={cn(CARD, "flex flex-col gap-1.5 px-6 py-4")}>
        <div className="flex items-baseline justify-between pb-1.5">
          <span className={EYEBROW}>Your mentees · {term} check-ins</span>
          {data.currentWeek != null && data.weekCount > 0 && (
            <span className="text-xs text-os-muted">
              Week <b className="font-extrabold text-foreground">{data.currentWeek} of {data.weekCount}</b>
            </span>
          )}
        </div>
        {data.mentees.map((m, i) => {
          const due = dueWeek(m.row);
          const written = m.row?.cells.filter((c) => c.state === "submitted").length ?? 0;
          return (
            <div
              key={m.pairId}
              className={cn("flex items-center gap-4 py-2.5", i < data.mentees.length - 1 && "border-b border-os-container/60")}
            >
              <div className="flex w-[180px] shrink-0 items-center gap-3 2xl:w-[220px]">
                <Avatar name={m.person.name} photoUrl={m.person.photoUrl} size="md" />
                <div className="flex min-w-0 flex-col">
                  <Link to={`/members/${m.person.id}`} className="truncate text-base font-extrabold leading-5 text-foreground">
                    {m.person.name}
                  </Link>
                  <span className="text-[13px] leading-4 text-os-grey">{m.person.role}</span>
                </div>
              </div>
              <div className="flex min-w-0 flex-1 items-center gap-1.5 2xl:gap-2">
                {m.row?.cells.map((c) => (
                  <GridCellView
                    key={c.week}
                    cell={c}
                    row={m.row!}
                    termId={data.termId!}
                    highlightMissing={false}
                    isCurrent={c.week === data.currentWeek}
                    onOpenNote={open}
                  />
                ))}
              </div>
              <div className="flex w-[104px] shrink-0 justify-end 2xl:w-[110px]">
                {due ? (
                  <span className="rounded-full bg-os-red px-2.5 py-0.5 text-xs font-extrabold leading-4 text-os-bg">
                    Wk {due} note due
                  </span>
                ) : (
                  <span className="text-[13px] text-os-grey">
                    {written} of {data.weekCount} weeks
                  </span>
                )}
              </div>
            </div>
          );
        })}
      </section>

      <section className={cn(CARD, "flex flex-col px-6 pt-5")}>
        <div className="pb-[18px]">
          <MenteeToggle mentees={data.mentees} activeId={active.pairId} onChange={setActiveId} />
        </div>
        <div className="flex flex-col border-t border-os-container/60 lg:flex-row lg:gap-7">
          <div className="flex flex-col pb-5 pt-4 lg:w-[280px] lg:shrink-0 lg:border-r lg:border-os-container/60 lg:pr-7">
            <Goals
              pairId={active.pairId}
              goals={active.goals}
              canAdd={false}
              title={
                <div className="flex w-full items-baseline justify-between">
                  <span className={EYEBROW}>{active.person.firstName}&apos;s goals</span>
                  <span className="text-xs text-os-muted">
                    {active.goals.filter((g) => g.doneAt).length} of {active.goals.length}
                  </span>
                </div>
              }
            />
            <p className="pt-2 text-xs leading-4 text-os-muted">
              Set by {active.person.firstName} · you can check these off together
            </p>
          </div>
          <div className="flex min-w-0 flex-1 flex-col gap-2.5 pb-5 pt-4">
            <div className="flex items-baseline justify-between">
              <span className={EYEBROW}>Notes</span>
              <span className="text-xs text-os-muted">Shared with {active.person.firstName}</span>
            </div>
            <Notepad pairId={active.pairId} pageId={active.sharedPageId} collabToken={collabToken} userName={userName} />
          </div>
        </div>
      </section>
    </div>
  );
}

// ─── Admin (boards 21e, 21g) ─────────────────────────────────────────────────

function CheckInsHeader({ term, right }: { term: string; right: ReactNode }) {
  return (
    <div className="flex items-baseline justify-between">
      <span className={EYEBROW}>{term} check-ins</span>
      <span className="text-[13px] text-os-grey">{right}</span>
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
          <span className={EYEBROW}>Mentor</span>
          <div className="flex items-center gap-3.5">
            <Avatar name={pairing.person.name} photoUrl={pairing.person.photoUrl} size="xl" />
            <div className="flex flex-col">
              <Link to={`/members/${pairing.person.id}`} className="text-lg font-extrabold leading-[22px] text-foreground">
                {pairing.person.name}
              </Link>
              <span className="text-sm text-os-grey">{pairing.person.role}</span>
            </div>
          </div>
          {pairing.oneOnOne && <OneOnOnePill slot={pairing.oneOnOne} />}
        </section>
        <section className={cn(CARD, "flex flex-1 flex-col gap-3 p-5")}>
          <span className={EYEBROW}>{term} check-ins</span>
          <div className="flex items-center justify-between gap-1">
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
      <section className={cn(CARD, "flex flex-col gap-1 px-6 py-5 no-scrollbar overscroll-none lg:min-h-0 lg:flex-1 lg:overflow-y-auto")}>
        <h3 className="pb-3 text-lg font-extrabold leading-6 text-foreground">Mentorship notes</h3>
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
          <span className={EYEBROW}>Mentees</span>
          {data.mentees.map((m) => (
            <div key={m.pairId} className="flex items-center gap-3">
              <Avatar name={m.person.name} photoUrl={m.person.photoUrl} size="lg" />
              <div className="flex min-w-0 flex-1 flex-col">
                <Link to={`/members/${m.person.id}`} className="truncate text-base font-extrabold leading-5 text-foreground">
                  {m.person.name}
                </Link>
                <span className="text-[13px] leading-4 text-os-grey">{m.person.role}</span>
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
                <Avatar name={m.person.name} photoUrl={m.person.photoUrl} size="compact" />
                <div className="flex flex-1 items-center justify-between gap-1">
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
      <section className={cn(CARD, "flex flex-col gap-1 px-6 py-5 no-scrollbar overscroll-none lg:min-h-0 lg:flex-1 lg:overflow-y-auto")}>
        <div className="flex items-center gap-4 pb-3">
          <h3 className="text-lg font-extrabold leading-6 text-foreground">Mentorship notes</h3>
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
      <span className="pb-1.5 text-xs font-extrabold uppercase leading-4 tracking-[0.12em] text-os-muted">{title}</span>
      {past.map((p, i) => (
        <div
          key={`${p.person.id}-${p.termCode}`}
          className={cn("flex items-center gap-3 py-2", i < past.length - 1 && "border-b border-os-container/60")}
        >
          <Avatar name={p.person.name} photoUrl={p.person.photoUrl} size="sm" />
          <Link to={`/members/${p.person.id}`} className="text-sm font-bold leading-[18px] text-os-grey hover:text-foreground">
            {p.person.name}
          </Link>
          <span className="min-w-0 flex-1 truncate text-[13px] text-os-muted">
            {p.person.role} · {p.projectName}
          </span>
          <span className="text-xs font-bold text-os-muted">{p.termCode}</span>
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
        <section className={cn(CARD, "flex items-center gap-5 px-6 py-5")}>
          <Avatar name={pairing.person.name} photoUrl={pairing.person.photoUrl} size="xl" />
          <div className="flex min-w-0 flex-1 flex-col gap-1">
            <span className={EYEBROW}>Current mentor</span>
            <span className="text-xl font-extrabold leading-6 text-foreground">{pairing.person.name}</span>
            <span className="text-sm text-os-grey">
              {pairing.person.role} · Mentoring {memberFirstName} since {pairing.sinceTermCode}
            </span>
          </div>
          <Link
            to={`/members/${pairing.person.id}`}
            className="inline-flex shrink-0 items-center gap-1.5 rounded-full border border-os-container px-4 py-2 text-sm font-semibold text-foreground hover:border-os-container-hi"
          >
            View profile ›
          </Link>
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
        <section className={cn(CARD, "flex flex-col gap-4 px-6 py-5")}>
          <span className={EYEBROW}>Current mentees · {term}</span>
          <div className="grid gap-4 sm:grid-cols-2">
            {mentees.map((m) => (
              <Link
                key={m.pairId}
                to={`/members/${m.person.id}`}
                className="flex items-center gap-3.5 rounded-2xl bg-os-card px-4 py-3.5 transition-colors hover:bg-os-card-hover"
              >
                <Avatar name={m.person.name} photoUrl={m.person.photoUrl} size="xl" />
                <span className="flex min-w-0 flex-col">
                  <span className="text-[17px] font-extrabold leading-[22px] text-foreground">{m.person.name}</span>
                  <span className="truncate text-[13px] text-os-grey">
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
