// The meeting recorder's state machine: fetches, polling, capture, backup,
// and open/setOpen — everything MeetingRecorder.tsx did before rendering was
// split out of it (specs/archive/meeting-recording-rail.md "Component split"). No
// rendering lives here; RecordingRail / RecordStartSheet / RecordingTranscript
// / EnhanceBar take this hook's return value as props.

import { useEffect, useMemo, useRef, useState } from "react";
import { useSearchParams } from "react-router";
import { useDialog } from "~/components/ui/dialog";
import { useToast } from "~/components/ui/toast";
import { desktopVersion, hasNativeRecorder } from "~/lib/desktop";
import { acquireCollabDoc, releaseCollabDoc } from "~/components/doc/collab-doc";
import { captureCallAudio, describeMicError, listMicDevices, openMic, startLevelMeter } from "./capture";
import {
  adoptDesktopSession,
  clearLiveSession,
  getLiveSession,
  liveSessionBlocker,
  startBrowserSession,
  stopLiveSession,
  useLiveSession,
} from "./live-session";
import { holdRecordingPresence, releaseRecordingPresence } from "./recording-presence";
import { findRemoteRecording, type RecordingAwarenessState } from "./awareness";
import {
  countSpeakersByChannel,
  formatClock,
  meetingNotesMarkdown,
  speakerFirstNameAt,
  transcriptParagraphs,
} from "./transcript";
import {
  applyEnhancePlan,
  localEditKeepIds,
  isUndoRedoTransaction,
  type EditorOp,
  type EnhanceBlockChange,
  type EnhanceMarkEntry,
  type SnapshotBlock,
  type StoredEnhanceNotes,
} from "./enhance-plan";
import { isUntouchedTemplate } from "~/calendar/lib/meeting-note-template";
import type {
  Channel,
  LatestRecording,
  PollRecordingResponse,
  ProcessingStage,
  RecordingProgress,
  RecordingStatus,
  RosterUser,
  Speakers,
  StartRecordingResponse,
  TranscriptLine,
} from "./types";

// Statuses the pickup effect treats as "still happening" — a LatestRecording
// in one of these gets the "follow read-only" treatment (remote set, no
// auto-open); Done/Failed just load in as this viewer's own done/failed
// phase, same as a `?transcript=` deep link.
const LIVE_STATUSES: ReadonlySet<RecordingStatus> = new Set(["Pending", "Recording", "Stopped", "Processing"]);

/** "Oct 10, 2:14 PM" in the viewer's own locale/timezone — the "Enhanced …"
 *  banner doesn't need the year since it's always recent. */
export function formatDateTime(iso: string): string {
  try {
    return new Date(iso).toLocaleString(undefined, { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });
  } catch {
    return iso;
  }
}

/** Shallow equality on id+mark+type+text, in order — lets the subscription
 *  callback keep pendingMarks's array identity stable across an unrelated
 *  keystroke (specs/archive/meeting-recording-rail.md Step 2: "Memoize so the rail
 *  does not rerender per keystroke when marks are unchanged"), while an edit
 *  to a marked block's own text (which changes its `text` field) still
 *  updates the rail row. */
function sameMarks(a: readonly EnhanceMarkEntry[], b: readonly EnhanceMarkEntry[]): boolean {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) {
    const x = a[i]!;
    const y = b[i]!;
    if (x.id !== y.id || x.mark !== y.mark || x.type !== y.type || x.text !== y.text) return false;
  }
  return true;
}

export function formatIsoDate(iso: string): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(iso);
  if (!m) return iso;
  const months = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  const monthIndex = Number(m[2]) - 1;
  return `${months[monthIndex] ?? m[2]} ${Number(m[3])}, ${m[1]}`;
}

export type Phase =
  | "idle"
  | "starting"
  | "recording"
  | "stopping"
  // Stopped, not yet committed to transcribing — the resume window the
  // server's `stop` (non-final) / `resume` actions exist for. Not named in
  // the client contract's summary phase chain, but "stopping" there covers
  // both "draining uploads" and "deciding what's next"; this is the second
  // half of that, kept as its own phase so the UI for it is simple.
  | "review"
  | "processing"
  | "done"
  | "failed";

export type CaptureMode = "browser" | "desktop" | null;

const POLL_MS = 3000;
const APP_WAIT_MS = 30_000;
// Desktop stop: how long to wait for the app's finish before offering a way out.
const STOP_WAIT_MS = 60_000;
// Poll latency varies by a few hundred ms; resyncing on every poll would
// nudge the displayed second back and forth.
const CLOCK_RESYNC_MS = 2000;

/** The live session's start on this device's clock, from the server's own
 *  measure of how long it has been running. */
function liveSessionStart(data: PollRecordingResponse): number | null {
  return typeof data.sessionSeconds === "number" ? Date.now() - data.sessionSeconds * 1000 : null;
}

type Backup = { id: string; link: string; aiEnabled: boolean; captureMode?: CaptureMode };
const backupKey = (documentName: string) => `dali:meeting-recording:${documentName}`;

function readBackup(documentName: string): Backup | null {
  try {
    const saved = JSON.parse(window.localStorage.getItem(backupKey(documentName)) ?? "null");
    return typeof saved?.id === "string" && typeof saved?.link === "string" ? saved : null;
  } catch {
    return null;
  }
}

function writeBackup(documentName: string, backup: Backup | null) {
  try {
    if (backup) window.localStorage.setItem(backupKey(documentName), JSON.stringify(backup));
    else window.localStorage.removeItem(backupKey(documentName));
  } catch {
    // Storage is unavailable (private window); the recording just isn't recoverable.
  }
}

function describeStartError(json: unknown): string {
  const code = (json as { error?: string } | null)?.error;
  if (code === "recordingDisabled") return "Meeting recording is turned off for this project.";
  if (code === "Not available") return "Meeting recording isn't available.";
  if (code === "Forbidden" || code === "forbidden") return "You don't have permission to record this document.";
  if (code === "noteRequired") return "This meeting has no note to record into.";
  if (code === "alreadyRecording") {
    const j = json as { ownerName?: string; ownerIsYou?: boolean };
    return j.ownerIsYou ? "You're already recording this note on another device." : `${j.ownerName ?? "Someone"} is already recording this note.`;
  }
  return code ?? "Couldn't start recording.";
}

const CONFLICT_MESSAGE = "Recording ended while this tab was in the background.";

const emptyLevels: Record<Channel, number> = { mic: 0, call: 0 };
const emptyStalled: Record<Channel, boolean> = { mic: false, call: false };

export type UseMeetingRecordingProps = {
  /** The collab room the notes land in. */
  documentName: string;
  scheduledMeetingId?: string;
  occurrenceStart?: string;
  /** The occurrence's attendees, for the speaker-rename chips. */
  roster?: RosterUser[];
  canEdit: boolean;
  /** Core can discard anyone's recording (the DELETE route already allows it). */
  isCore?: boolean;
  /** The note's newest recording when this viewer didn't start it here, any
   *  status: a live one shown in place of Record so a second one is never
   *  started, a Done/Failed one picked up the same way a `?transcript=`
   *  link would be (no other device or local backup required). */
  latestRecording?: LatestRecording | null;
  /** Appends the notes Markdown, then the transcript lines under a collapsed
   *  toggle heading. False when the editor isn't ready. */
  onInsert: (markdown: string, transcript: string[]) => boolean;
  /** Opens the start sheet immediately (arriving via `?record=1`). */
  autoOpen?: boolean;
  /** Lets the recorder join the note's own collab awareness to flag "Recording
   *  · <name>" for every other viewer (RecordingPresencePill reads the same
   *  room). Omit to skip that — e.g. a read-only transcript view that never
   *  starts a recording of its own. */
  collabToken?: string | null;
  /** The page's seeded-template fields (specs/meeting-notes-model.md §1) —
   *  drives the Write notes / Enhance notes label and whether empty template
   *  headings get hidden on apply. */
  seededFromPageId?: string | null;
  seededTemplateHash?: string | null;
  /** A snapshot of the live editor's top-level blocks plus whole-body plain
   *  text, read fresh whenever Enhance needs it. Null while the editor isn't
   *  ready yet. */
  getNoteState?: () => { blocks: SnapshotBlock[]; bodyText: string } | null;
  /** Replays Enhance's merge ops against the live editor and inserts the
   *  transcript toggle if it isn't already there. `ok: false` when the editor
   *  isn't ready; `priorBlocks` is renderEnhanceOps's captured prior JSON for
   *  every updated block, for the hook to persist as StoredEnhanceNotes.
   *  priorBlocks. */
  onApplyEnhance?: (
    ops: EditorOp[],
    recordingId: string,
    transcript: string[],
    speakerAt: (atSeconds: number) => string | null,
  ) => { ok: boolean; priorBlocks?: Record<string, unknown> };
  /** Subscribes to every document change (local or remote) once the editor is
   *  ready; returns an unsubscribe. The callback receives the reserved-mark
   *  scan of the CURRENT document (findEnhanceMarks) and the change list from
   *  that one transaction (editor.onChange's getChanges()) — this hook stays
   *  BlockNote-free, so the route computes both and hands over plain data
   *  (specs/archive/meeting-recording-rail.md Step 2: "Pending is derived from the
   *  document, not from a flag"). Called once immediately on subscribe with
   *  the document's current marks and an empty change list, so a note that
   *  already has marks on arrival starts in "pending review" without
   *  waiting for an edit. */
  subscribeDocumentChanges?: (
    cb: (ctx: { marks: EnhanceMarkEntry[]; changes: EnhanceBlockChange[] }) => void,
  ) => () => void;
  /** Clears one block's tint (Keep) / restores or removes it (Revert) on the
   *  live editor. Single-block versions back the rail row buttons, the
   *  side-menu items, and a local edit on an already-marked block; the "all"
   *  versions re-derive the marks fresh at call time and skip ids already
   *  gone (specs/archive/meeting-recording-rail.md Step 2: "Concurrent review"),
   *  returning the count kept/reverted for the live-region announcement. */
  onKeepBlock?: (id: string) => void;
  onRevertBlock?: (id: string, priorBlocks: Record<string, unknown>) => void;
  onKeepAllBlocks?: () => number;
  onRevertAllBlocks?: (priorBlocks: Record<string, unknown>) => number;
  /** The meeting note's project, when it's on one; otherwise each suggested
   *  task picks its own. */
  projectId?: string | null;
  /** Fired once per task created from a suggestion line, so the note can swap
   *  the line (by block id) for the task block. */
  onRemoveBlock?: (id: string) => void;
  onTaskCreated?: (blockId: string, task: { taskId: string; projectId: string; label: string }) => void;
  /** Rewrites the Transcript toggle's children with the current paragraphs
   *  after a successful speaker rename, once the transcript is already in
   *  the note (insertedAt or enhancedAt set) — otherwise the names baked
   *  into it at Insert/Enhance time go stale. False/no-op when there's no
   *  toggle to rewrite (nothing inserted yet) or the editor isn't ready. */
  onSpeakersChanged?: (paragraphs: string[]) => boolean;
};

export function useMeetingRecording({
  documentName,
  scheduledMeetingId,
  occurrenceStart,
  roster = [],
  canEdit,
  isCore = false,
  latestRecording = null,
  onInsert,
  autoOpen,
  collabToken,
  seededFromPageId = null,
  seededTemplateHash = null,
  getNoteState,
  onApplyEnhance,
  subscribeDocumentChanges,
  onKeepBlock,
  onRevertBlock,
  onKeepAllBlocks,
  onRevertAllBlocks,
  projectId = null,
  onTaskCreated,
  onRemoveBlock,
  onSpeakersChanged,
}: UseMeetingRecordingProps) {
  const dialog = useDialog();
  const toast = useToast();
  const [searchParams, setSearchParams] = useSearchParams();
  const desktopVer = desktopVersion();

  const [phase, setPhase] = useState<Phase>("idle");
  const [open, setOpen] = useState(false);
  const [noteVersion, setNoteVersion] = useState(0);
  useEffect(() => {
    if (autoOpen) setOpen(true);
  }, [autoOpen]);
  // `?transcript=<id>` opens an existing recording's Done view read-only for
  // anyone who can view the note (the GET route widens for them), even a
  // viewer this component otherwise wouldn't render anything for.
  const transcriptParam = searchParams.get("transcript");
  // `&at=<seconds>` (citation chips, specs/meeting-notes-model.md §3) scrolls
  // to and highlights the transcript line closest to that moment.
  const atParam = searchParams.get("at");
  const atSeconds = atParam !== null && atParam !== "" && Number.isFinite(Number(atParam)) ? Number(atParam) : null;
  const highlightLineRef = useRef<HTMLParagraphElement | null>(null);

  const [recordingId, setRecordingId] = useState<string | null>(null);
  const [link, setLink] = useState<string | null>(null);
  const [aiEnabled, setAiEnabled] = useState(false);
  const [captureMode, setCaptureMode] = useState<CaptureMode>(null);
  const [appUnreachable, setAppUnreachable] = useState(false);

  const [polledChannels, setChannelsActive] = useState<Channel[]>([]);
  const [recordedSeconds, setRecordedSeconds] = useState(0);
  const [startedAt, setStartedAt] = useState(0);
  const [now, setNow] = useState(0);

  const [lines, setLines] = useState<TranscriptLine[]>([]);
  const [speakers, setSpeakers] = useState<Speakers>({});
  // Server-resolved display name per assigned speaker key (resolveSpeakerNames
  // on the server) — covers a speaker renamed to a lab member outside
  // `roster` (picked from the chip's member search), merged with an
  // optimistic update in setSpeaker so the chip doesn't wait on the next poll.
  const [speakerNames, setSpeakerNames] = useState<Record<string, string>>({});
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  // Someone else's recording (or this user's from another device) that this
  // page is following rather than driving.
  const [remote, setRemote] = useState<{ ownerName: string; ownerIsYou: boolean } | null>(null);
  // Server-reported time of the most recent uploaded chunk, for a follower's
  // "last audio …" status-line suffix (statusLineFor).
  const [lastChunkAt, setLastChunkAt] = useState<string | null>(null);
  const [insertedAt, setInsertedAt] = useState<string | null>(null);
  const [finalized, setFinalized] = useState(false);
  const [stoppingSince, setStoppingSince] = useState(0);
  // Set on a successful setSpeaker, compared to enhancedAt so the rail can
  // tell "these enhanced notes still have the names they were written with"
  // from "a speaker was renamed after Enhance ran" (specs/meeting-notes-
  // model.md §2 follow-up: renaming after Insert/Enhance left stale names).
  const [speakersChangedAt, setSpeakersChangedAt] = useState<string | null>(null);

  // Enhance (specs/meeting-notes-model.md §2; inline review in
  // specs/archive/meeting-recording-rail.md Step 2).
  const [enhanceNotes, setEnhanceNotes] = useState<StoredEnhanceNotes | null>(null);
  const [enhancedAt, setEnhancedAt] = useState<string | null>(null);
  const [enhancedByName, setEnhancedByName] = useState<string | null>(null);
  const [enhanceBusy, setEnhanceBusy] = useState(false);
  const [enhanceError, setEnhanceError] = useState<string | null>(null);
  // Blocks the live document currently carries a reserved tint on — derived
  // from the document on every change, not a flag (Step 2: "Pending is
  // derived from the document"). Drives the "pending review" rail state.
  const [pendingMarks, setPendingMarks] = useState<EnhanceMarkEntry[]>([]);
  // Mirrors pendingMarks for the subscription callback's own "had marks
  // before this change" check — a ref so the callback (identity-stable across
  // renders via subscribeDocumentChanges's effect deps) always reads the
  // latest value rather than one captured at subscribe time.
  const pendingMarksRef = useRef<EnhanceMarkEntry[]>([]);
  // "N blocks changed while this ran and were left as typed" — captured once,
  // at the moment Enhance writes, from applyEnhancePlan's own `skipped` count;
  // nothing to re-derive from the document afterward (a skipped block was
  // never marked).
  const [enhanceSkipped, setEnhanceSkipped] = useState(0);
  // ISO timestamp set when the last mark cleared, by any means (Step 2).
  const [reviewedAt, setReviewedAt] = useState<string | null>(null);
  const [progress, setProgress] = useState<RecordingProgress | null>(null);
  // "Kept N changes."/"Reverted N changes." — the rail's dedicated live-region
  // text for Keep all/Revert all, distinct from the status line (Step 2
  // Accessibility).
  const [reviewAnnouncement, setReviewAnnouncement] = useState<string | null>(null);
  // Set true as soon as a "reviewed" POST is sent for the marks currently
  // clearing, so a transaction that fires onChange more than once for the
  // same clear-to-zero never double-posts; reset whenever a fresh Enhance
  // write lands (new marks on the way, so a future clear should post again).
  const reviewedPostedRef = useRef(false);
  // "Someone enhanced this note after your preview." — the 409 case
  // (specs/archive/meeting-recording-rail.md's "stale preview" state, replacing the
  // old reload confirm dialog).
  const [stalePreview, setStalePreview] = useState(false);
  // Citation-chip click target (specs/archive/meeting-recording-rail.md "Citation
  // chips"): scrolls/highlights a transcript line without relying on the
  // `?at=` URL param, which only matters on first mount.
  const [scrollTarget, setScrollTarget] = useState<number | null>(null);

  // Start-sheet config.
  const [useDesktopApp, setUseDesktopApp] = useState(hasNativeRecorder);
  const [micDeviceId, setMicDeviceId] = useState<string | undefined>(undefined);
  const [micDevices, setMicDevices] = useState<MediaDeviceInfo[]>([]);
  const [micLevel, setMicLevel] = useState(0);
  const [micPreviewError, setMicPreviewError] = useState<string | null>(null);
  const [callAudioWanted, setCallAudioWanted] = useState(false);
  const [callAudioUnsupported, setCallAudioUnsupported] = useState(false);

  const segmentRef = useRef(0);
  const claimed = useRef(false);
  const handledStop = useRef<string | null>(null);

  const liveSession = useLiveSession();
  const ownSession =
    liveSession && liveSession.recordingId === recordingId && liveSession.captureMode === "browser" && !remote
      ? liveSession
      : null;
  const ownLive = phase === "recording" && liveSession?.recordingId === recordingId ? liveSession : null;
  const noSound = Boolean(ownLive?.noSound);
  const micDevice = ownLive?.micDevice ?? null;
  const callAudioOff = Boolean(ownLive?.callAudioOff);
  const channelsActive = ownSession ? ownSession.channelsActive : polledChannels;
  const levels = ownSession ? ownSession.levels : emptyLevels;
  const stalled = ownSession ? ownSession.stalled : emptyStalled;

  const live = phase === "starting" || phase === "recording" || phase === "stopping";

  // Clears everything locally without deleting the server row — the path
  // after a successful Write notes/Insert transcript, which leaves the row
  // in place with insertedAt set (spec: "Both leave the row in place").
  function clearLocalState() {
    if (recordingId) clearLiveSession(recordingId);
    writeBackup(documentName, null);
    setRecordingId(null);
    setLink(null);
    setCaptureMode(null);
    setAppUnreachable(false);
    setRecordedSeconds(0);
    setLines([]);
    setSpeakers({});
    setSpeakerNames({});
    setError(null);
    setBusy(false);
    setRemote(null);
    setLastChunkAt(null);
    setInsertedAt(null);
    setFinalized(false);
    setSpeakersChangedAt(null);
    setEnhanceNotes(null);
    setEnhancedAt(null);
    setEnhancedByName(null);
    setEnhanceError(null);
    setPendingMarks([]);
    pendingMarksRef.current = [];
    setEnhanceSkipped(0);
    setReviewedAt(null);
    setReviewAnnouncement(null);
    reviewedPostedRef.current = false;
    setStalePreview(false);
    segmentRef.current = 0;
    setPhase("idle");
    setOpen(false);
    if (transcriptParam) {
      const next = new URLSearchParams(searchParams);
      next.delete("transcript");
      setSearchParams(next, { replace: true });
    }
  }

  // Discard, or abandoning a recording before it ever captured anything —
  // both delete the server row, unlike clearLocalState's keep-the-row path.
  function reset() {
    if (recordingId) {
      void fetch(`/api/meeting-recordings/${recordingId}`, { method: "DELETE", credentials: "include" }).catch(
        () => null,
      );
    }
    clearLocalState();
  }

  // The row was deleted under us (the owner discarded it, or the finalizer
  // swept it): nothing to poll, nothing to keep.
  function recordingGone() {
    clearLocalState();
    toast.info(remote && !remote.ownerIsYou ? `${remote.ownerName} discarded the recording.` : "This recording was deleted.");
  }

  // ─── Pick a left-behind recording back up ──────────────────────────────
  async function pickUp(
    saved: Backup,
    own: Backup | null,
    following: Pick<LatestRecording, "ownerName" | "ownerIsYou" | "since"> | null,
    isCancelled: () => boolean,
  ) {
    const res = await fetch(`/api/meeting-recordings/${saved.id}`, { credentials: "include" }).catch(() => null);
    if (isCancelled() || claimed.current) return;
    if (!res) return;
    if (!res.ok) {
      if (res.status === 404) writeBackup(documentName, null);
      return;
    }
    const data = (await res.json()) as PollRecordingResponse;
    if (isCancelled() || claimed.current) return;
    claimed.current = true;
    setRecordingId(saved.id);
    setLink(saved.link || null);
    setAiEnabled(data.aiEnabled ?? saved.aiEnabled);
    setChannelsActive(data.channels as Channel[]);
    setRecordedSeconds(data.recordedSeconds);
    setLines(data.lines);
    setSpeakers(data.speakers);
    setSpeakerNames(data.speakerNames ?? {});
    setLastChunkAt(data.lastChunkAt ?? null);
    setInsertedAt(data.insertedAt ?? null);
    setFinalized(Boolean(data.finalizedAt));
    setEnhanceNotes(data.notes ?? null);
    setEnhancedAt(data.enhancedAt ?? null);
    setEnhancedByName(data.enhancedBy ?? null);
    setReviewedAt(data.reviewedAt ?? null);
    segmentRef.current = Math.max(0, (data.segmentStarts?.length ?? 1) - 1);
    if (data.error) setError(data.error);
    const liveStart = liveSessionStart(data);
    if (following) {
      setRemote({ ownerName: following.ownerName, ownerIsYou: following.ownerIsYou });
      setStartedAt(liveStart ?? new Date(following.since).getTime());
    }
    const inMemory = getLiveSession();
    const adoptable =
      own?.captureMode === "browser" && inMemory?.recordingId === saved.id && inMemory.captureMode === "browser"
        ? inMemory
        : null;
    if (adoptable && (data.status === "Pending" || data.status === "Recording" || data.status === "Stopped")) {
      setCaptureMode("browser");
      setStartedAt(adoptable.startedAt);
      if (adoptable.status === "stopped") handledStop.current = `${adoptable.recordingId}:${adoptable.startedAt}`;
      if (adoptable.conflicted) {
        setError(CONFLICT_MESSAGE);
        setPhase("processing");
      } else {
        setPhase(adoptable.status === "stopped" ? "review" : adoptable.status);
      }
      setOpen(true);
    } else if ((data.status === "Pending" || data.status === "Recording") && own?.captureMode === "browser") {
      // The tab that was capturing reloaded, so its mic is gone. Stop the
      // session rather than show a clock over nothing; Continue picks it up.
      setCaptureMode("browser");
      void fetch(`/api/meeting-recordings/${saved.id}`, {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "stop" }),
      }).catch(() => null);
      setError("Recording stopped when this page reloaded. Continue to pick it up.");
      setPhase("review");
      setOpen(true);
    } else if (data.status === "Pending" || data.status === "Recording") {
      setCaptureMode("desktop"); // no local capture to drive: follow the row by polling
      if (!following) setStartedAt(liveStart ?? Date.now());
      setPhase(data.status === "Pending" ? "starting" : "recording");
      if (!following) setOpen(true);
    } else if (data.status === "Stopped") {
      setCaptureMode((m) => m ?? own?.captureMode ?? "desktop");
      setPhase("review");
      if (!following) setOpen(true);
    } else if (data.status === "Processing") {
      setPhase("processing");
    } else if (data.status === "Done") {
      setPhase("done");
      if (transcriptParam) setOpen(true);
    } else {
      setPhase("failed");
      if (transcriptParam) setOpen(true);
    }
  }

  useEffect(() => {
    if (claimed.current) return;
    const own = readBackup(documentName);
    const saved: Backup | null =
      own ??
      (transcriptParam ? { id: transcriptParam, link: "", aiEnabled: false } : null) ??
      (latestRecording ? { id: latestRecording.id, link: "", aiEnabled: false } : null);
    if (!saved) return;
    const following =
      !own && !transcriptParam && latestRecording && LIVE_STATUSES.has(latestRecording.status)
        ? latestRecording
        : null;
    let cancelled = false;
    void pickUp(saved, own, following, () => cancelled);
    return () => {
      cancelled = true;
    };
    // transcriptParam/searchParams only matter on first mount (a backup already
    // claimed shouldn't be re-evaluated when the URL changes later).
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [documentName]);

  // ─── Follow a recording someone starts after this page loaded ──────────
  useEffect(() => {
    if (!collabToken || phase !== "idle" || claimed.current) return;
    const entry = acquireCollabDoc(documentName, collabToken);
    const awareness = entry.provider.awareness;
    if (!awareness) {
      releaseCollabDoc(documentName);
      return;
    }
    let cancelled = false;
    let tried: string | null = null;
    const check = () => {
      if (claimed.current) return;
      const states = awareness.getStates() as Map<number, RecordingAwarenessState>;
      const found = findRemoteRecording(states, entry.ydoc.clientID);
      if (!found?.recordingId || found.recordingId === tried) return;
      tried = found.recordingId;
      const localUserId = (awareness.getLocalState()?.user as { userId?: string } | undefined)?.userId;
      void pickUp(
        { id: found.recordingId, link: "", aiEnabled: false },
        null,
        {
          ownerName: found.name,
          ownerIsYou: Boolean(localUserId) && found.userId === localUserId,
          since: new Date(found.since).toISOString(),
        },
        () => cancelled,
      );
    };
    awareness.on("change", check);
    check();
    return () => {
      cancelled = true;
      awareness.off("change", check);
      releaseCollabDoc(documentName);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [phase === "idle", documentName, collabToken]);

  // ─── This tab's browser capture, which lives in live-session.ts ────────
  useEffect(() => {
    if (!ownSession) return;
    if (ownSession.status === "stopping" && phase === "recording") {
      setStoppingSince(Date.now());
      setPhase("stopping");
      return;
    }
    if (ownSession.status !== "stopped") return;
    const key = `${ownSession.recordingId}:${ownSession.startedAt}`;
    if (handledStop.current === key) return;
    handledStop.current = key;
    if (ownSession.conflicted) {
      setError(CONFLICT_MESSAGE);
      setPhase("processing");
      return;
    }
    const seconds = ownSession.stoppedSeconds ?? 0;
    setRecordedSeconds((s) => s + seconds);
    setPhase("review");
  }, [ownSession?.status, ownSession?.startedAt, ownSession?.conflicted]);

  useEffect(() => {
    if (recordingId && (phase === "processing" || phase === "done" || phase === "failed")) clearLiveSession(recordingId);
  }, [phase, recordingId]);

  // ─── Recording presence: tell every other viewer via collab awareness ──
  const presenceIdRef = useRef<string | null>(null);
  useEffect(() => {
    const announcing = phase === "recording" || phase === "stopping";
    if (announcing && collabToken && !remote && recordingId) {
      holdRecordingPresence({ recordingId, documentName, collabToken });
      presenceIdRef.current = recordingId;
    } else if (!announcing && presenceIdRef.current) {
      releaseRecordingPresence(presenceIdRef.current);
      presenceIdRef.current = null;
    }
  }, [phase, recordingId, documentName, collabToken, remote]);

  // ─── Elapsed-time tick while live (both capture modes) ─────────────────
  useEffect(() => {
    if (phase !== "recording" && phase !== "stopping") return;
    setNow(Date.now());
    const id = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(id);
  }, [phase, captureMode]);

  // ─── Desktop deep-link liveness poll (no local capture to time by) ─────
  useEffect(() => {
    if (captureMode !== "desktop" || !recordingId) return;
    if (phase !== "starting" && phase !== "recording" && phase !== "stopping") return;
    let cancelled = false;
    const createdAt = Date.now();
    async function tick() {
      const res = await fetch(`/api/meeting-recordings/${recordingId}`, { credentials: "include" }).catch(
        () => null,
      );
      if (cancelled || !res) return;
      if (res.status === 404) {
        recordingGone();
        return;
      }
      if (!res.ok) return;
      const data = (await res.json()) as PollRecordingResponse;
      if (cancelled) return;
      setChannelsActive(data.channels as Channel[]);
      setRecordedSeconds(data.recordedSeconds);
      setLastChunkAt(data.lastChunkAt ?? null);
      setInsertedAt(data.insertedAt ?? null);
      if (data.finalizedAt !== undefined) setFinalized(Boolean(data.finalizedAt));
      if (data.notes !== undefined) setEnhanceNotes(data.notes ?? null);
      if (data.enhancedAt !== undefined) setEnhancedAt(data.enhancedAt ?? null);
      if (data.enhancedBy !== undefined) setEnhancedByName(data.enhancedBy ?? null);
      if (data.reviewedAt !== undefined) setReviewedAt(data.reviewedAt ?? null);
      if (data.aiEnabled !== undefined) setAiEnabled(data.aiEnabled);
      setProgress(data.status === "Processing" ? (data.progress ?? null) : null);
      if (data.status === "Recording") {
        setAppUnreachable(false);
        const liveStart = liveSessionStart(data);
        setPhase((p) => {
          // The app has claimed the recording: the clock starts here, not
          // when the deep link was opened.
          if (p === "starting") setStartedAt(liveStart ?? Date.now());
          return p === "starting" ? "recording" : p;
        });
        if (liveStart !== null) setStartedAt((s) => (Math.abs(s - liveStart) > CLOCK_RESYNC_MS ? liveStart : s));
      } else if (data.status === "Stopped") {
        setPhase("review");
      } else if (data.status === "Processing") {
        setPhase("processing");
      } else if (data.status === "Done") {
        setLines(data.lines);
        setSpeakers(data.speakers);
        setSpeakerNames(data.speakerNames ?? {});
        setPhase("done");
      } else if (data.status === "Failed") {
        if (data.error) setError(data.error);
        setPhase("failed");
      } else if (Date.now() - createdAt > APP_WAIT_MS) {
        setAppUnreachable(true);
      }
    }
    void tick();
    const id = setInterval(tick, POLL_MS);
    return () => {
      cancelled = true;
      clearInterval(id);
    };
  }, [recordingId, captureMode, phase]);

  // ─── Processing poll ─────────────────────────────────────────────────────
  useEffect(() => {
    if (phase !== "processing" || !recordingId) return;
    let cancelled = false;
    async function tick() {
      const res = await fetch(`/api/meeting-recordings/${recordingId}`, { credentials: "include" }).catch(
        () => null,
      );
      if (cancelled || !res) return;
      if (res.status === 404) {
        recordingGone();
        return;
      }
      if (!res.ok) return;
      const data = (await res.json()) as PollRecordingResponse;
      if (cancelled) return;
      setInsertedAt(data.insertedAt ?? null);
      if (data.finalizedAt !== undefined) setFinalized(Boolean(data.finalizedAt));
      if (data.notes !== undefined) setEnhanceNotes(data.notes ?? null);
      if (data.enhancedAt !== undefined) setEnhancedAt(data.enhancedAt ?? null);
      if (data.enhancedBy !== undefined) setEnhancedByName(data.enhancedBy ?? null);
      if (data.reviewedAt !== undefined) setReviewedAt(data.reviewedAt ?? null);
      if (data.aiEnabled !== undefined) setAiEnabled(data.aiEnabled);
      setProgress(data.status === "Processing" ? (data.progress ?? null) : null);
      if (data.status === "Done") {
        setLines(data.lines);
        setSpeakers(data.speakers);
        setSpeakerNames(data.speakerNames ?? {});
        setPhase("done");
      } else if (data.status === "Failed") {
        if (data.error) setError(data.error);
        setPhase("failed");
      }
    }
    void tick();
    const id = setInterval(tick, POLL_MS);
    return () => {
      cancelled = true;
      clearInterval(id);
    };
  }, [phase, recordingId]);

  // ─── Mic preview while the start sheet is open and unstarted ────────────
  useEffect(() => {
    if (!open || phase !== "idle" || useDesktopApp) return;
    let cancelled = false;
    let stream: MediaStream | null = null;
    let stopMeter: (() => void) | null = null;
    setMicPreviewError(null);
    void (async () => {
      try {
        stream = await openMic(micDeviceId);
        if (cancelled) {
          stream.getTracks().forEach((t) => t.stop());
          return;
        }
        stopMeter = startLevelMeter(stream, setMicLevel);
        const devices = await listMicDevices();
        if (cancelled) return;
        setMicDevices(devices);
        if (!micDeviceId && devices[0]) setMicDeviceId(devices[0].deviceId);
      } catch (err) {
        if (!cancelled) setMicPreviewError(describeMicError(err));
      }
    })();
    return () => {
      cancelled = true;
      stopMeter?.();
      stream?.getTracks().forEach((t) => t.stop());
      setMicLevel(0);
    };
  }, [open, phase, useDesktopApp, micDeviceId]);

  // Processing finishing never auto-opens the rail (specs/meeting-recording-
  // rail.md "When the rail opens on its own") — the top-bar button already
  // shows "Transcript"; a toast covers the case where nobody's watching.
  const notifiedDoneRef = useRef<string | null>(null);
  const autoEnhanceEligible =
    phase === "done" &&
    Boolean(recordingId) &&
    canEdit &&
    aiEnabled &&
    lines.length > 0 &&
    (!remote || remote.ownerIsYou) &&
    !transcriptParam &&
    !(latestRecording && latestRecording.id === recordingId && !latestRecording.ownerIsYou) &&
    !insertedAt &&
    !enhancedAt &&
    pendingMarks.length === 0 &&
    !stalePreview;
  useEffect(() => {
    if (phase !== "done" || !recordingId) return;
    if (notifiedDoneRef.current === recordingId) return;
    notifiedDoneRef.current = recordingId;
    if (!open && !autoEnhanceEligible) toast.info("Transcript ready.");
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [phase, recordingId]);

  const highlightAt = scrollTarget ?? atSeconds;
  useEffect(() => {
    if (phase !== "done" || highlightAt === null) return;
    highlightLineRef.current?.scrollIntoView({ block: "center" });
  }, [phase, highlightAt, lines.length]);

  // ─── Inline review: scan the document for Enhance marks on every change ──
  // Enhance only ever starts from the owner's own open page (the auto-start
  // effect below), never as a server-side or background write to the shared note.
  useEffect(() => {
    if (!subscribeDocumentChanges) return;
    let bump = 0;
    const unsubscribe = subscribeDocumentChanges(({ marks, changes }) => {
      if (!bump) {
        bump = requestAnimationFrame(() => {
          bump = 0;
          setNoteVersion((v) => v + 1);
        });
      }
      const keepIds = localEditKeepIds(changes, marks);
      for (const id of keepIds) onKeepBlock?.(id);
      const effective = keepIds.length ? marks.filter((m) => !keepIds.includes(m.id)) : marks;
      const undoRedo = isUndoRedoTransaction(changes);

      const hadMarks = pendingMarksRef.current.length > 0;
      setPendingMarks((prev) => (sameMarks(prev, effective) ? prev : effective));
      pendingMarksRef.current = effective;

      if (hadMarks && effective.length === 0 && !undoRedo && !reviewedPostedRef.current && recordingId) {
        reviewedPostedRef.current = true;
        const postedAt = new Date().toISOString();
        setReviewedAt(postedAt);
        void fetch(`/api/meeting-recordings/${recordingId}`, {
          method: "POST",
          credentials: "include",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ action: "reviewed" }),
        })
          .then((res) => res.json())
          .then((json: { reviewedAt?: string }) => {
            if (typeof json?.reviewedAt === "string") setReviewedAt(json.reviewedAt);
          })
          .catch(() => null);
      }
    });
    return () => {
      if (bump) cancelAnimationFrame(bump);
      unsubscribe();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [subscribeDocumentChanges, recordingId]);

  function openInApp(href: string) {
    try {
      (window.top ?? window).location.href = href;
    } catch {
      window.location.href = href;
    }
  }

  async function createRow(captureSource: "desktop" | "browser"): Promise<StartRecordingResponse | null> {
    try {
      const res = await fetch("/api/meeting-recordings", {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          documentName,
          scheduledMeetingId,
          occurrenceStart,
          captureSource,
          appVersion: desktopVer,
          clientPlatform: navigator.platform,
        }),
      });
      const json = await res.json().catch(() => null);
      if (res.status === 409 && json?.error === "alreadyRecording" && typeof json.recordingId === "string") {
        // Lost the race to someone else (or to this user's other device):
        // follow their recording instead of failing.
        claimed.current = true;
        setRecordingId(json.recordingId);
        setRemote({ ownerName: String(json.ownerName ?? "Someone"), ownerIsYou: Boolean(json.ownerIsYou) });
        setStartedAt(typeof json.since === "string" ? new Date(json.since).getTime() : Date.now());
        setCaptureMode("desktop");
        setPhase(json.status === "Pending" ? "starting" : json.status === "Processing" ? "processing" : json.status === "Stopped" ? "review" : "recording");
        return null;
      }
      if (!res.ok || typeof json?.id !== "string") {
        setError(describeStartError(json));
        return null;
      }
      return json as StartRecordingResponse;
    } catch {
      setError("Couldn't start recording.");
      return null;
    }
  }

  async function startDesktop() {
    setError(null);
    const created = await createRow("desktop");
    if (!created) {
      setOpen(true);
      return;
    }
    setRecordingId(created.id);
    setLink(created.link);
    setAiEnabled(created.aiEnabled);
    writeBackup(documentName, { id: created.id, link: created.link, aiEnabled: created.aiEnabled, captureMode: "desktop" });
    setCaptureMode("desktop");
    setAppUnreachable(false);
    const startedAt = Date.now();
    setStartedAt(startedAt);
    setPhase("starting");
    adoptDesktopSession({ recordingId: created.id, documentName, status: "starting", startedAt });
    openInApp(created.link);
  }

  function startLive(id: string, micStream: MediaStream, callStream: MediaStream | null) {
    return startBrowserSession({
      recordingId: id,
      documentName,
      micStream,
      callStream,
      segment: segmentRef.current,
      onCallAudioEnded: () => toast.info("Call audio stopped. Still recording your microphone."),
    });
  }

  function abandonStart(id: string, message: string) {
    setError(message);
    setOpen(true);
    void fetch(`/api/meeting-recordings/${id}`, { method: "DELETE", credentials: "include" }).catch(() => null);
    setRecordingId(null);
    writeBackup(documentName, null);
  }

  async function startBrowser() {
    setError(null);
    const blocker = liveSessionBlocker(documentName);
    if (blocker) {
      setError(blocker.message);
      setOpen(true);
      return;
    }
    const created = await createRow("browser");
    if (!created) {
      setOpen(true);
      return;
    }
    setRecordingId(created.id);
    setLink(created.link);
    setAiEnabled(created.aiEnabled);
    writeBackup(documentName, { id: created.id, link: created.link, aiEnabled: created.aiEnabled, captureMode: "browser" });
    setCaptureMode("browser");
    segmentRef.current = 0;

    let micStream: MediaStream;
    try {
      micStream = await openMic(micDeviceId);
    } catch (err) {
      abandonStart(created.id, describeMicError(err));
      return;
    }

    let callStream: MediaStream | null = null;
    if (callAudioWanted) {
      callStream = await captureCallAudio().catch(() => null);
      if (!callStream) {
        setCallAudioUnsupported(true);
        toast.info("Call audio isn't available in this browser. Recording your microphone only.");
      }
    }
    try {
      setStartedAt(await startLive(created.id, micStream, callStream));
    } catch (err) {
      abandonStart(created.id, describeMicError(err));
      return;
    }
    setPhase("recording");
  }

  async function stop() {
    if (phase === "stopping" || phase === "processing" || phase === "review") return;
    setStoppingSince(Date.now());
    setPhase("stopping");
    if (!recordingId) return;
    if (!remote && getLiveSession()?.recordingId === recordingId) {
      await stopLiveSession();
      return;
    }
    await fetch(`/api/meeting-recordings/${recordingId}`, {
      method: "POST",
      credentials: "include",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "stop" }),
    }).catch(() => null);
    // A follower has no local capture to drain — stay in "stopping" until
    // the poll sees the owner's device finish (Stopped/Processing) or the
    // row disappear (404), same as the owner's own desktop capture below.
    if (!drives) {
      toast.info("Stop requested. The recorder's device finishes uploading first.");
      return;
    }
    // Desktop capture: the app is still flushing its last chunks. Stay in
    // "stopping" until the poll sees the app's finish (Stopped), so Transcribe
    // can't dispatch a job that misses the mic channel.
    if (captureMode === "desktop") return;
    setPhase("review");
  }

  // Stop in the dock and panel means "I'm done": stop capturing, then go
  // straight to transcribing. Pause is the plain stop above, which leaves the
  // recording resumable (the review phase).
  const finishAfterStop = useRef(false);
  async function stopAndTranscribe() {
    if (phase === "review") return finishAndTranscribe();
    finishAfterStop.current = true;
    await stop();
  }
  useEffect(() => {
    if (phase === "review" && finishAfterStop.current) {
      finishAfterStop.current = false;
      void finishAndTranscribe();
    } else if (phase !== "stopping") {
      finishAfterStop.current = false;
    }
    // finishAndTranscribe is recreated each render and reads current state;
    // only the phase moving to review should trigger it.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [phase]);

  async function finishAndTranscribe() {
    if (!recordingId) return;
    setBusy(true);
    const res = await fetch(`/api/meeting-recordings/${recordingId}`, {
      method: "POST",
      credentials: "include",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "stop", final: true }),
    }).catch(() => null);
    setBusy(false);
    if (res && res.status === 403) {
      const json = (await res.json().catch(() => null)) as { error?: string } | null;
      if (json?.error === "ownerOnly") {
        toast.error("Only the recorder can transcribe while their device is still uploading.");
        return;
      }
    }
    setPhase("processing");
  }

  // Try again after a failed dispatch: the audio is still on the server, so
  // ask it to process once more and go back to waiting.
  async function retryProcessing() {
    if (!recordingId) return;
    setError(null);
    const res = await fetch(`/api/meeting-recordings/${recordingId}`, {
      method: "POST",
      credentials: "include",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "stop", final: true }),
    }).catch(() => null);
    if (!res?.ok) {
      setFinalized(true);
      setError("This recording can't be processed again. Record it again.");
      return;
    }
    setPhase("processing");
  }

  async function resume() {
    if (!recordingId) return;
    setError(null);
    const res = await fetch(`/api/meeting-recordings/${recordingId}`, {
      method: "POST",
      credentials: "include",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "resume" }),
    }).catch(() => null);
    if (!res?.ok) {
      setError("Couldn't continue recording.");
      return;
    }
    segmentRef.current += 1;
    if (captureMode === "desktop") {
      if (link) openInApp(link);
      setAppUnreachable(false);
      const startedAt = Date.now();
      setStartedAt(startedAt);
      setPhase("starting");
      adoptDesktopSession({ recordingId, documentName, status: "starting", startedAt });
      return;
    }
    try {
      const micStream = await openMic(micDeviceId);
      const callStream = callAudioWanted && !callAudioUnsupported ? await captureCallAudio().catch(() => null) : null;
      setStartedAt(await startLive(recordingId, micStream, callStream));
      setPhase("recording");
    } catch (err) {
      setError(describeMicError(err));
    }
  }

  async function discard() {
    const ok = await dialog.confirm({
      title: "Discard this recording?",
      description: "The transcript is deleted and can't be recovered. Insert it into the note first if you want to keep it.",
      confirmLabel: "Discard",
      tone: "destructive",
    });
    if (!ok) return;
    // Tints never outlive the rail (specs/archive/meeting-recording-rail.md Step 2).
    if (pendingMarks.length > 0) revertAll();
    reset();
  }

  /** Inserts the markdown + transcript into the note. Unlike before the
   *  rail, this does NOT clear local state — the recording stays visible in
   *  the "inserted" state (specs/archive/meeting-recording-rail.md) until Discard. */
  function insert(notes: string | null) {
    const paragraphs = transcriptParagraphs(lines, speakers, roster);
    const markdown = meetingNotesMarkdown(notes);
    if (!markdown && paragraphs.length === 0) {
      setError("There's nothing in this recording to insert.");
      return false;
    }
    if (!onInsert(markdown, paragraphs)) {
      setError("The note is still loading. Try again in a moment.");
      return false;
    }
    if (recordingId) {
      void fetch(`/api/meeting-recordings/${recordingId}`, {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "inserted" }),
      }).catch(() => null);
    }
    setInsertedAt(new Date().toISOString());
    if (recordingId) clearLiveSession(recordingId);
    return true;
  }

  // Whether the note still reads exactly as its seeded template did — drives
  // the Done panel's Write notes / Enhance notes label and the request's
  // untouchedTemplate flag (specs/meeting-notes-model.md §1, §2).
  function currentlyUntouched(): boolean {
    const state = getNoteState?.();
    if (!state) return false;
    return isUntouchedTemplate({ seededFromPageId, seededTemplateHash }, state.bodyText);
  }

  // Bumped by cancelEnhanceGenerating; enhanceNow checks it after every await
  // so a Cancel click during "generating" (no AbortController — the fetches
  // themselves still finish) stops short of writing marks into the document,
  // the one effect that matters once someone's told it to stop.
  const enhanceGenRef = useRef(0);

  /** Generates the plan and immediately applies it — specs/meeting-recording-
   *  rail.md Step 2: "Preview is a write. There is no separate Apply step."
   *  Snapshots "Before enhance", takes the enhanced lock (still first, same
   *  as the old Apply), replays the ops in one editor transaction
   *  (onApplyEnhance → renderEnhanceOps), then persists the priorBlocks that
   *  render captured. Always regenerates fresh: there's no cached preview to
   *  reuse when every click is a write. */
  async function enhanceNow(): Promise<void> {
    if (!recordingId || !onApplyEnhance || enhanceBusy) return;
    const state = getNoteState?.();
    if (!state) {
      setEnhanceError("The note is still loading. Try again in a moment.");
      return;
    }
    const myGen = ++enhanceGenRef.current;
    const live = () => enhanceGenRef.current === myGen;
    setEnhanceBusy(true);
    setEnhanceError(null);
    setStalePreview(false);
    try {
      const untouchedTemplate = isUntouchedTemplate({ seededFromPageId, seededTemplateHash }, state.bodyText);
      const res = await fetch("/api/ai/meeting-notes/enhance", {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ recordingId, blocks: state.blocks, untouchedTemplate, hasMarks: pendingMarks.length > 0 }),
      });
      const json = await res.json().catch(() => null);
      if (!res.ok || !json?.plan) {
        if (live()) setEnhanceError(json?.error ?? "Couldn't generate notes.");
        return;
      }
      if (!live()) return;
      const notes = json as StoredEnhanceNotes;
      setEnhanceNotes(notes);

      await fetch("/api/collab/versions", {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name: documentName, label: "Before enhance" }),
      }).catch(() => null);
      if (!live()) return;

      const lockRes = await fetch(`/api/meeting-recordings/${recordingId}`, {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "enhanced", snapshotAt: notes.snapshotAt }),
      });
      if (lockRes.status === 409) {
        if (live()) setStalePreview(true);
        return;
      }
      const lockJson = await lockRes.json().catch(() => null);
      if (!lockRes.ok) {
        if (live()) setEnhanceError(lockJson?.error ?? "Couldn't save.");
        return;
      }
      if (!live()) return;

      const { ops, skipped } = applyEnhancePlan(notes.snapshot, state.blocks, notes.plan, { untouchedTemplate });
      const paragraphs = transcriptParagraphs(lines, speakers, roster);
      const result = onApplyEnhance(ops, recordingId, paragraphs, (at) =>
        speakerFirstNameAt(lines, at, speakers, roster, speakerNames),
      );
      if (!result.ok) {
        setEnhanceError("The note is still loading. Try again in a moment.");
        return;
      }

      setEnhanceSkipped(skipped);
      reviewedPostedRef.current = false;
      setEnhancedAt(typeof lockJson?.enhancedAt === "string" ? lockJson.enhancedAt : new Date().toISOString());
      setEnhancedByName(typeof lockJson?.enhancedBy === "string" ? lockJson.enhancedBy : null);

      // priorBlocks is only known once render has captured it, so it rides a
      // second call to the same lock action (its own staleness check still
      // passes: nothing wrote notes.snapshotAt in between).
      if (result.priorBlocks && Object.keys(result.priorBlocks).length > 0) {
        const priorBlocks = result.priorBlocks;
        setEnhanceNotes((prev) => (prev ? { ...prev, priorBlocks } : prev));
        void fetch(`/api/meeting-recordings/${recordingId}`, {
          method: "POST",
          credentials: "include",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ action: "enhanced", snapshotAt: notes.snapshotAt, priorBlocks }),
        }).catch(() => null);
      }
    } catch {
      if (live()) setEnhanceError("Couldn't generate notes.");
    } finally {
      if (live()) setEnhanceBusy(false);
    }
  }

  const autoEnhancedRef = useRef<string | null>(null);
  useEffect(() => {
    if (!autoEnhanceEligible || !recordingId || enhanceBusy) return;
    if (autoEnhancedRef.current === recordingId) return;
    if (!getNoteState?.()) return;
    autoEnhancedRef.current = recordingId;
    void enhanceNow();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [autoEnhanceEligible, recordingId, enhanceBusy, noteVersion]);

  /** "Cancel" while generating: stops this run short of writing anything
   *  (the in-flight requests still finish; their results are ignored). */
  function cancelEnhanceGenerating() {
    enhanceGenRef.current++;
    setEnhanceBusy(false);
  }

  /** "Reload preview" on the stale-preview state: just re-runs enhanceNow —
   *  there's no separate preview step to regenerate into any more. */
  function reloadStalePreview() {
    setStalePreview(false);
    void enhanceNow();
  }

  /** "Cancel" on the stale-preview state: dismisses the notice without
   *  retrying. */
  function dismissStalePreview() {
    setStalePreview(false);
  }

  /** "Revert all and enhance again" while pending review (Step 2: "so an
   *  unreviewed note is never stuck"). */
  async function revertAllAndEnhanceAgain() {
    if (pendingMarks.length > 0) revertAll();
    await enhanceNow();
  }

  /** Keep/Revert one block — the rail row buttons, the side-menu items, and
   *  a local edit on an already-marked block (the subscription effect
   *  above) all funnel through these. */
  function keepBlock(id: string) {
    onKeepBlock?.(id);
  }

  function revertBlock(id: string) {
    onRevertBlock?.(id, enhanceNotes?.priorBlocks ?? {});
  }

  /** Keep all / Revert all: iterate the marks present at click time (the
   *  route's keepAllEnhance/revertAllEnhance re-derive from the live editor,
   *  skipping ids already gone — Step 2: "Concurrent review"). Announces the
   *  count on the rail's dedicated live region. */
  function keepAll(): number {
    const count = onKeepAllBlocks?.() ?? 0;
    if (count > 0) setReviewAnnouncement(`Kept ${count} change${count === 1 ? "" : "s"}.`);
    return count;
  }

  function revertAll(): number {
    const count = onRevertAllBlocks?.(enhanceNotes?.priorBlocks ?? {}) ?? 0;
    if (count > 0) setReviewAnnouncement(`Reverted ${count} change${count === 1 ? "" : "s"}.`);
    return count;
  }

  /** Scrolls the note to a marked block and flashes it. Plain DOM — every
   *  BlockNote block carries a `data-id` attribute on its outer element, so
   *  no editor reference is needed (same attribute the read-only-checklist
   *  toggle in DocEditorImpl.tsx already keys off). */
  function scrollToBlock(id: string) {
    const el = document.querySelector<HTMLElement>(`[data-id="${id}"]`);
    if (!el) return;
    el.scrollIntoView({ block: "center" });
    el.classList.add("dali-cursor-flash");
    setTimeout(() => el.classList.remove("dali-cursor-flash"), 1500);
  }

  async function createTasksFromItems(
    items: {
      index: number;
      title: string;
      assigneeId?: string;
      dueAt?: string;
      status?: string;
      projectId?: string;
      blockId?: string;
    }[],
  ): Promise<boolean> {
    if (!recordingId || items.length === 0) return true;
    const res = await fetch(`/api/meeting-recordings/${recordingId}`, {
      method: "POST",
      credentials: "include",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        action: "createTasks",
        items: items.map(({ blockId: _blockId, ...item }) => item),
      }),
    }).catch(() => null);
    const json = await res?.json().catch(() => null);
    const created = (json?.created ?? []) as { index: number; taskId: string }[];
    const ok = Boolean(res?.ok);
    if (!ok) setEnhanceError(json?.error ?? "Couldn't create tasks.");
    if (created.length === 0) return ok;
    setEnhanceNotes((prev) => {
      if (!prev) return prev;
      const actionItems = prev.plan.actionItems.map((item, i) => {
        const hit = created.find((c) => c.index === i);
        return hit ? { ...item, taskId: hit.taskId } : item;
      });
      return { ...prev, plan: { ...prev.plan, actionItems } };
    });
    for (const c of created) {
      const src = items.find((it) => it.index === c.index);
      const taskProjectId = src?.projectId ?? projectId;
      if (src?.blockId && taskProjectId) {
        onTaskCreated?.(src.blockId, { taskId: c.taskId, projectId: taskProjectId, label: src.title });
      }
    }
    return ok;
  }

  /** Renames a diarized speaker — to a roster member or a member found via
   *  the chip's search (`value` is their userId either way), to another
   *  speaker's own current assignment ("Same as …"), or to free text
   *  ("Someone else…"). `displayName` is the label to show immediately,
   *  before the next poll's server-resolved `speakerNames` lands; omit it
   *  only when `value` already IS the display text (free text, or a roster
   *  member whose name `roster` already resolves). The rail's speaker chip
   *  (RecordingTranscript.tsx) resolves both before calling this. */
  async function setSpeaker(speakerKey: string, value: string, displayName?: string) {
    if (!value.trim()) return;
    const previousSpeakers = speakers;
    const previousNames = speakerNames;
    const nextSpeakers = { ...speakers, [speakerKey]: value };
    const nextNames = { ...speakerNames, [speakerKey]: displayName ?? value };
    setSpeakers(nextSpeakers);
    setSpeakerNames(nextNames);
    if (!recordingId) return;
    const res = await fetch(`/api/meeting-recordings/${recordingId}`, {
      method: "POST",
      credentials: "include",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "speakers", speakers: { [speakerKey]: value } }),
    }).catch(() => null);
    if (!res?.ok) {
      setSpeakers(previousSpeakers);
      setSpeakerNames(previousNames);
      toast.error("Couldn't rename that speaker.");
      return;
    }
    setSpeakersChangedAt(new Date().toISOString());
    // The transcript's names are already baked into the note (Insert or
    // Enhance ran) — rewrite the Transcript toggle so it doesn't go stale.
    if (insertedAt || enhancedAt) {
      onSpeakersChanged?.(transcriptParagraphs(lines, nextSpeakers, roster, nextNames));
    }
  }

  /** A citation chip's plain click (TranscriptChipHoverLayer): opens the rail
   *  and scrolls the transcript to `at`, highlighting the nearest line. */
  function jumpToTranscript(at: number) {
    setOpen(true);
    setScrollTarget(at);
  }

  // Backing out before anything was captured — nothing worth keeping.
  function cancelStart() {
    reset();
  }

  // The desktop app never answered the deep link: drop that row and reset to
  // the idle sheet with the browser radio selected, ready for Start recording.
  // The old row has to be gone before the new start, or the server answers
  // alreadyRecording and this client ends up following its own dead row.
  async function retryDesktopStart() {
    const stale = recordingId;
    setAppUnreachable(false);
    setRecordingId(null);
    setPhase("idle");
    writeBackup(documentName, null);
    if (stale) {
      clearLiveSession(stale);
      await fetch(`/api/meeting-recordings/${stale}`, { method: "DELETE", credentials: "include" }).catch(() => null);
    }
    await startDesktop();
  }

  function switchToBrowserAfterUnreachable() {
    if (recordingId) {
      void fetch(`/api/meeting-recordings/${recordingId}`, { method: "DELETE", credentials: "include" }).catch(
        () => null,
      );
    }
    setRecordingId(null);
    writeBackup(documentName, null);
    setUseDesktopApp(false);
    setPhase("idle");
  }

  const hasTranscript = lines.length > 0;
  // Owner of this recording from this page, the same user following their
  // other device, or Core: who may stop/discard/transcribe it.
  const drives = !remote || remote.ownerIsYou;
  const canDiscard = canEdit && (drives || isCore);
  // Any editor of the note may stop someone else's recording — the owner's
  // device going silent otherwise leaves nobody but the owner with an exit.
  const canStopOthers = canEdit;
  const stopStuck =
    phase === "stopping" && (captureMode === "desktop" || !drives) && stoppingSince > 0 && now - stoppingSince > STOP_WAIT_MS;
  // Both capture modes count locally while live; the server's recordedSeconds
  // only moves when a session finishes.
  const elapsed = phase === "recording" ? recordedSeconds + (now - startedAt) / 1000 : recordedSeconds;

  const micOptions = useMemo(
    () => micDevices.map((d, i) => ({ value: d.deviceId, label: d.label || `Microphone ${i + 1}` })),
    [micDevices],
  );

  const speakerCounts = countSpeakersByChannel(lines);
  const speakerKeys = useMemo(() => [...new Set(lines.filter((l) => l.speaker).map((l) => l.speaker!))], [lines]);
  const sortedLines = useMemo(() => [...lines].sort((a, b) => a.at - b.at), [lines]);
  const highlightLineIndex =
    highlightAt !== null && sortedLines.length > 0
      ? sortedLines.reduce(
          (best, l, i) => (best === -1 || Math.abs(l.at - highlightAt) < Math.abs(sortedLines[best]!.at - highlightAt) ? i : best),
          -1,
        )
      : -1;

  const canShowRecorder = canEdit || Boolean(transcriptParam);

  return {
    // Props passed through for convenience.
    canEdit,
    isCore,
    roster,
    projectId,
    getNoteState,
    noteVersion,
    seededFromPageId,
    seededTemplateHash,

    // Core state.
    phase,
    open,
    setOpen,
    recordingId,
    link,
    aiEnabled,
    captureMode,
    appUnreachable,
    desktopVer,
    channelsActive,
    levels,
    stalled,
    noSound,
    micDevice,
    callAudioOff,
    recordedSeconds,
    now,
    lines,
    speakers,
    speakerNames,
    error,
    busy,
    remote,
    lastChunkAt,
    insertedAt,
    finalized,
    stoppingSince,
    speakersChangedAt,

    // Enhance state.
    enhanceNotes,
    enhancedAt,
    enhancedByName,
    enhanceBusy,
    enhanceError,
    stalePreview,
    pendingMarks,
    enhanceSkipped,
    reviewedAt,
    reviewAnnouncement,
    progress,
    processingStage: (phase === "processing" ? (progress?.stage ?? "starting") : null) as ProcessingStage | null,

    // Start-sheet config.
    useDesktopApp,
    micDeviceId,
    setMicDeviceId,
    micDevices,
    micOptions,
    micLevel,
    micPreviewError,
    callAudioWanted,
    setCallAudioWanted,
    callAudioUnsupported,

    // Derived.
    live,
    hasTranscript,
    drives,
    canDiscard,
    canStopOthers,
    stopStuck,
    elapsed,
    speakerCounts,
    speakerKeys,
    sortedLines,
    highlightLineIndex,
    highlightLineRef,
    canShowRecorder,
    transcriptParam,
    atSeconds,
    highlightAt,

    // Actions.
    startDesktop,
    startBrowser,
    stop,
    stopAndTranscribe,
    finishAndTranscribe,
    retryProcessing,
    resume,
    discard,
    insert,
    currentlyUntouched,
    enhanceNow,
    cancelEnhanceGenerating,
    reloadStalePreview,
    dismissStalePreview,
    revertAllAndEnhanceAgain,
    keepBlock,
    revertBlock,
    keepAll,
    revertAll,
    scrollToBlock,
    createTasksFromItems,
    removeBlock: (id: string) => onRemoveBlock?.(id),
    setSpeaker,
    jumpToTranscript,
    cancelStart,
    retryDesktopStart,
    switchToBrowserAfterUnreachable,
  };
}

export type UseMeetingRecording = ReturnType<typeof useMeetingRecording>;
