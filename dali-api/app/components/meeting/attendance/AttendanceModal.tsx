import { STATUS_DOT as STATUS_DOT_CLASS } from "~/lib/status-meaning";
import { useCallback, useEffect, useId, useMemo, useRef, useState } from "react";
import { Check } from "lucide-react";
import { Modal, ModalHeader } from "~/components/Modal";
import { modalCardClass } from "~/components/os-chrome";
import { AttendeeScanner } from "~/components/AttendeeScanner";
import { Avatar } from "~/components/ui/Avatar";
import { Button } from "~/components/ui/Button";
import { Segmented } from "~/components/ui/Segmented";
import { useDialog } from "~/components/ui/dialog";
import { useToast } from "~/components/ui/toast";
import { cn } from "~/lib/cn";
import type { AttendanceStatus } from "~/calendar/lib/attendance-summary";
import { AttendanceHoverCard } from "./AttendanceHoverCard";
import { PendingRequestRow } from "./PendingRequestRow";
import { StatusMenu, type StatusChoice } from "./StatusMenu";
import { conflictMessage, shortName } from "./attendance-copy";
import {
  bodyForChoice,
  bodyForTap,
  bulkTargets,
  firstName,
  gridRows,
  needsAbsentConfirm,
  newlyCheckedIn,
  optimistic,
  relativeAgo,
  statusParam,
  summaryParts,
  tileNote,
  type MarkBody,
} from "./attendance-prompt-model";
import type { AttendancePanelData, PanelRow } from "./types";

const DOT: Record<AttendanceStatus, string> = {
  Here: STATUS_DOT_CLASS.done,
  Absent: STATUS_DOT_CLASS.stopped,
  Excused: STATUS_DOT_CLASS.waiting,
};
const JUST_NOW_MS = 60_000;
const NOTE_MAX = 500;

type Mode = "tap" | "scan";
type ScanEntry = { userId: string; name: string; already: boolean; at: number };

export function AttendanceModal({
  open,
  panel,
  canScan,
  onClose,
  onPanel,
  onRefresh,
  now = () => Date.now(),
}: {
  open: boolean;
  panel: AttendancePanelData;
  canScan: boolean;
  onClose: () => void;
  onPanel: (update: (panel: AttendancePanelData) => AttendancePanelData) => void;
  onRefresh: () => Promise<void> | void;
  now?: () => number;
}) {
  const titleId = useId();
  const dialog = useDialog();
  const toast = useToast();
  const [mode, setMode] = useState<Mode>("tap");
  const [busy, setBusy] = useState<Set<string>>(new Set());
  const [bulkBusy, setBulkBusy] = useState(false);
  const [justNow, setJustNow] = useState<Map<string, number>>(new Map());
  const [scans, setScans] = useState<ScanEntry[]>([]);
  const mine = useRef<Set<string>>(new Set());
  const summaryRef = useRef<HTMLParagraphElement | null>(null);
  const prevRows = useRef<PanelRow[]>(panel.rows);

  useEffect(() => {
    const arrived = newlyCheckedIn(prevRows.current, panel.rows).filter((r) => !mine.current.has(r.userId));
    prevRows.current = panel.rows;
    if (arrived.length === 0) return;
    const at = now();
    setJustNow((prev) => {
      const next = new Map(prev);
      for (const r of arrived) next.set(r.userId, at);
      return next;
    });
    for (const r of arrived) {
      toast.info(r.source === "Scan" ? `${shortName(r.name)} was scanned in.` : `${shortName(r.name)} checked in.`);
    }
  }, [panel.rows, now, toast]);

  const rowById = useMemo(() => new Map(panel.rows.map((r) => [r.userId, r])), [panel.rows]);
  const grid = useMemo(() => gridRows(panel), [panel]);
  const targets = useMemo(() => bulkTargets(panel), [panel]);
  const summary = summaryParts(panel);
  const canDecide = panel.isOrganizer || panel.isCoreOrAdmin;
  const startedMin = Math.max(0, Math.floor((now() - new Date(panel.startIso).getTime()) / 60_000));

  const setBusyFor = (userId: string, on: boolean) =>
    setBusy((prev) => {
      const next = new Set(prev);
      if (on) next.add(userId);
      else next.delete(userId);
      return next;
    });

  const write = useCallback(
    async (row: PanelRow, body: MarkBody): Promise<"ok" | "conflict" | "error"> => {
      mine.current.add(row.userId);
      onPanel((p) => ({ ...p, rows: p.rows.map((r) => (r.userId === row.userId ? optimistic(r, body) : r)) }));
      try {
        const res = await fetch(`/api/scheduled-meetings/${panel.meetingId}/attendance`, {
          method: "POST",
          credentials: "include",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            userId: row.userId,
            occurrenceStart: panel.occurrenceStart,
            expectedStatus: statusParam(row.status),
            ...body,
          }),
        });
        if (res.status === 409) {
          const json = (await res.json().catch(() => null)) as {
            current?: { status: AttendanceStatus | null; late: boolean; markedByUserId: string | null };
          } | null;
          const cur = json?.current;
          const by = cur?.markedByUserId ? (panel.names[cur.markedByUserId] ?? null) : null;
          toast.info(conflictMessage(row.name, cur?.status ?? null, cur?.late ?? false, by));
          return "conflict";
        }
        if (!res.ok) {
          toast.error(`Couldn’t save attendance for ${shortName(row.name)}.`);
          return "error";
        }
        return "ok";
      } catch {
        toast.error(`Couldn’t save attendance for ${shortName(row.name)}.`);
        return "error";
      } finally {
        void onRefresh();
      }
    },
    [panel.meetingId, panel.occurrenceStart, panel.names, onPanel, onRefresh, toast],
  );

  const run = async (row: PanelRow, body: MarkBody) => {
    setBusyFor(row.userId, true);
    try {
      await write(row, body);
    } finally {
      setBusyFor(row.userId, false);
    }
  };

  const choose = async (row: PanelRow, choice: StatusChoice) => {
    if (choice === "reason") {
      const note = await dialog.prompt({
        title: `Reason for ${shortName(row.name)}`,
        label: "Reason",
        defaultValue: row.reason ?? "",
        multiline: true,
        confirmLabel: "Save",
        validate: (v) => (v.length > NOTE_MAX ? `Keep it under ${NOTE_MAX} characters.` : null),
      });
      if (note === null) return;
      await run(row, { note: note.trim() || null });
      return;
    }
    if (choice === "absent" && needsAbsentConfirm(row)) {
      const first = firstName(row.name);
      const ok = await dialog.confirm({
        title: `Mark ${first} absent?`,
        description: `${first} already checked in. Their check-in stays in the history either way.`,
        confirmLabel: "Mark absent",
      });
      if (!ok) return;
    }
    await run(row, bodyForChoice(choice, row));
  };

  const tap = (row: PanelRow) => {
    const body = bodyForTap(row);
    if (body) void run(row, body);
  };

  const markEveryone = async () => {
    setBulkBusy(true);
    try {
      await Promise.all(targets.map((row) => write(row, { status: "here", late: false })));
    } finally {
      setBulkBusy(false);
    }
  };

  const onScanned = (userId: string) => {
    const row = rowById.get(userId);
    mine.current.add(userId);
    setScans((prev) =>
      [{ userId, name: shortName(row?.name ?? "Someone"), already: row?.status === "Here", at: now() }, ...prev].slice(0, 6),
    );
    void onRefresh();
  };

  const nowMs = now();

  return (
    <Modal
      open={open}
      onClose={onClose}
      labelledBy={titleId}
      initialFocusRef={summaryRef}
      containerClassName={modalCardClass("max-w-[560px]")}
    >
      <ModalHeader
        titleId={titleId}
        title={`Who made it to ${panel.meetingTitle}?`}
        subtitle={`Started ${startedMin} min ago. ${
          canScan ? "Scan passes or tap names, whichever is faster." : "Tap the people who are here."
        }`}
        onClose={onClose}
        className="mb-4"
      />

      <div className="flex items-center justify-between gap-3">
        <p
          ref={summaryRef}
          tabIndex={-1}
          className="text-lg font-normal tabular-nums text-muted-foreground focus:outline-none"
          data-testid="attendance-prompt-summary"
        >
          <span className="font-medium text-foreground">{summary.here}</span> of {summary.of} here
          {summary.excused > 0 && ` · ${summary.excused} excused`}
        </p>
        <Button variant="secondary" disabled={targets.length === 0 || bulkBusy} onClick={() => void markEveryone()}>
          Mark everyone here
        </Button>
      </div>

      {canScan && (
        <Segmented<Mode>
          className="mt-4"
          ariaLabel="How to mark"
          value={mode}
          onChange={setMode}
          options={[
            { value: "tap", label: "Tap names" },
            { value: "scan", label: "Scan passes" },
          ]}
        />
      )}

      {mode === "scan" ? (
        <div className="mt-4 flex flex-col gap-3">
          <AttendeeScanner meetingId={panel.meetingId} occurrenceStart={panel.occurrenceStart} onMarked={onScanned} />
          {scans.length > 0 && (
            <ul className="flex flex-col gap-2" aria-label="Recent scans">
              {scans.map((s) => (
                <li key={`${s.userId}-${s.at}`} className="flex items-center gap-2.5 text-sm">
                  <Avatar photoUrl={rowById.get(s.userId)?.photoUrl ?? null} name={s.name} size="compact" />
                  <span className={cn("min-w-0 flex-1 truncate", s.already ? "text-muted-foreground" : "font-medium text-foreground")}>
                    {s.already ? `${s.name} was already here` : `${s.name} is here`}
                  </span>
                  <span className="shrink-0 text-xs text-os-muted">{relativeAgo(s.at, nowMs)}</span>
                </li>
              ))}
            </ul>
          )}
        </div>
      ) : (
        <>
          {panel.pendingRequests.length > 0 && (
            <section className="mt-4" aria-label="Can’t make it">
              <h3 className="mb-2 text-xs font-bold uppercase tracking-[0.08em] text-muted-foreground">
                Can’t make it · {panel.pendingRequests.length}
              </h3>
              <ul className="flex flex-col gap-2">
                {panel.pendingRequests.map((req) => {
                  const photoUrl = rowById.get(req.userId)?.photoUrl ?? null;
                  return (
                    <li key={req.id} className="rounded-os-item border border-border bg-popover px-3">
                      {canDecide ? (
                        <PendingRequestRow
                          meetingId={panel.meetingId}
                          request={{ id: req.id, name: req.name, reason: req.reason, photoUrl }}
                          started
                          onDecided={() => void onRefresh()}
                        />
                      ) : (
                        <div className="flex items-center gap-3 py-2">
                          <Avatar photoUrl={photoUrl} name={req.name} size="compact" />
                          <span className="min-w-0 flex-1">
                            <span className="block truncate text-sm font-medium text-foreground">{shortName(req.name)}</span>
                            <span className="block truncate text-xs text-muted-foreground">“{req.reason}”</span>
                          </span>
                        </div>
                      )}
                    </li>
                  );
                })}
              </ul>
            </section>
          )}

          <ul className="mt-4 grid grid-cols-2 gap-2 sm:grid-cols-3" aria-label="People">
            {grid.map((row) => {
              const here = row.status === "Here";
              const at = justNow.get(row.userId);
              const note = tileNote(row, at !== undefined && nowMs - at < JUST_NOW_MS);
              const pending = busy.has(row.userId);
              return (
                <li
                  key={row.userId}
                  className={cn(
                    "flex h-11 items-center gap-1 rounded-os-item border pr-1 transition-colors",
                    here
                      ? "border-[color-mix(in_srgb,var(--color-os-accent-ink)_55%,transparent)] bg-[color-mix(in_srgb,var(--color-os-accent)_35%,transparent)]"
                      : "border-border bg-popover",
                  )}
                >
                  <AttendanceHoverCard row={row} startIso={panel.startIso}>
                    <button
                      type="button"
                      aria-pressed={here}
                      aria-label={`${row.name}${note ? `, ${note.text}` : ""}`}
                      disabled={pending}
                      onClick={() => tap(row)}
                      className="flex h-full min-w-0 flex-1 items-center gap-2 rounded-os-item pl-1.5 text-left disabled:opacity-60"
                    >
                      <Avatar photoUrl={row.photoUrl} name={row.name} size="compact" />
                      <span className="min-w-0 flex-1">
                        <span
                          className={cn(
                            "block truncate text-sm",
                            here ? "font-semibold text-os-accent-ink" : "text-muted-foreground",
                          )}
                        >
                          {shortName(row.name)}
                        </span>
                        {note && (
                          <span className="flex items-center gap-1 truncate text-xs text-muted-foreground">
                            {note.dot && <span className={cn("h-1.5 w-1.5 shrink-0 rounded-full", DOT[note.dot])} aria-hidden />}
                            {note.text}
                          </span>
                        )}
                      </span>
                      {here && !note && <Check className="h-4 w-4 shrink-0 text-os-accent-ink" aria-hidden />}
                    </button>
                  </AttendanceHoverCard>
                  <StatusMenu
                    name={row.name}
                    status={row.status}
                    late={row.late}
                    reason={row.reason}
                    disabled={pending}
                    onPick={(choice) => void choose(row, choice)}
                  />
                </li>
              );
            })}
          </ul>
        </>
      )}

      <div className="mt-5 flex justify-end">
        <Button onClick={onClose}>Done</Button>
      </div>
    </Modal>
  );
}
