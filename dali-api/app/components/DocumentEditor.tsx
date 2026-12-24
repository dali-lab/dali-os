import { buttonClasses } from "~/components/ui/Button";
import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent,
  type ReactNode,
  type RefObject,
} from "react";
import { useNavigate, useRevalidator } from "react-router";
import { BookOpen, Check, CloudOff, Copy, Download, FileDown, FolderInput, FolderSearch, History, LayoutTemplate, Link, Loader2, List, MessageSquare, MoreHorizontal, Printer, Search, Upload, Users } from "lucide-react";
import { DocEditor, appendBlocks, stripBlockIds, type DocSyncState, type TocHeading } from "~/components/doc";
import type { DocEditorInstance } from "~/components/doc/schema/build";
import { DocCommentsPanel, useDocThreadCount } from "~/components/doc/comments";
import { pageDocName } from "~/collab/roomName";
import { PresenceProvider } from "./collab/PresenceProvider";
import { PresenceBar } from "./collab/PresenceBar";
import { FIND_SHORTCUT, isFindShortcut, isVersionHistoryShortcut, VERSION_HISTORY_SHORTCUT } from "~/lib/shortcuts";
import { VersionHistoryPanel } from "./collab/VersionHistoryPanel";
import { TagPicker, canManageDocTags, type DocTag } from "./TagPicker";
import { PageBarTitle } from "~/components/shell/page-bar-slot";
import { PageBarShareButton } from "~/components/shell/PageBarShareButton";
import { PageBarMenuItems, PageBarPortal, SHELL_HEADER_VAR, pageBarTextButton, usePageBarSlot } from "~/components/shell/page-bar-slot";
import { useTaskProjects } from "~/components/doc/task/task-api";
import { taskBlockConfig } from "~/components/doc/task/task-composer-state";
import { PageIconPicker } from "./doc-chrome/PageIconPicker";
import { PageCover } from "./doc-chrome/PageCover";
import { DocToc } from "./doc-chrome/DocToc";
import { relativeTime } from "~/lib/relative-time";
import { Menu, Select, Tooltip } from "~/components/ui/floating";
import { revealInDriveHref } from "~/drive/lib/drive-crumbs";
import { useOsChrome } from "~/components/os-chrome";
import { Spinner } from "~/components/ui/Spinner";
import { cn } from "~/lib/cn";
import { Z } from "~/components/ui/z";
import { ShareDialog } from "~/components/sharing/ShareDialog";
import { FolderPicker } from "~/components/drive/FolderPicker";
import { useDriveDestinations } from "~/components/drive/use-drive-destinations";
import { useMovePage } from "~/components/drive/use-move-page";
import { useToast } from "~/components/ui/toast";
import { MARKDOWN_IMPORT_ACCEPT, importMarkdownFile } from "~/lib/markdown-import-client";
import { createNotebookRequest, notebookRequest, sendJson } from "~/components/notebooks/notebook-requests";
import { ImportTemplateDialog } from "./doc-chrome/ImportTemplateDialog";
import { labMeetingNoteDefaultOptions, templateToggleLabel, type MeetingNoteType } from "./doc-chrome/template-menu";
import { FindReplaceBar } from "./doc/find";
import {
  DEFAULT_TYPOGRAPHY,
  type PageTypography,
} from "~/drive/lib/page-typography";
import { OS_SURFACE_CLASS } from "~/components/ui/floating/styles";
import { Modal, ModalHeader } from "~/components/Modal";
import { Drawer } from "~/components/ui/Drawer";
import { RECORDING_RAIL_TITLE_ID } from "~/components/meeting-recorder/RecordingRail";
import { Tabs } from "~/components/ui/Tabs";

// Reusable, abstract document surface: a Notion-style large title, a
// collaborative rich-text body, lab tags, doc-level comments, and PDF/Word
// export. Keyed off a Page id so it can be dropped onto any FreeForm page
// (project docs today; meeting notes / PRDs / etc. later) — it knows nothing
// about projects.
//
// The body lives in the collab room `doc:{pageId}:body`. The title is the
// Page.title field, saved via a debounced API call.
//
// Edit mode is GONE: the editor renders once with editable={canEdit}. There is
// no pencil, no "Done editing", no read/edit reflow. Read-only users see the
// same layout, inert.
export type BacklinkPage = {
  id: string;
  title: string;
  iconEmoji?: string | null;
};

const DOWNLOAD_FORMATS = [
  { format: "pdf", label: "PDF" },
  { format: "docx", label: "Word" },
  { format: "md", label: "Markdown" },
] as const;

type HistoryEditor = { surface: { current: HTMLElement | null }; panel: boolean };
const historyEditors = new Set<HistoryEditor>();

export function pickHistoryEditor(active: Element | null): HistoryEditor | undefined {
  const all = [...historyEditors];
  return (
    all.find((entry) => active && entry.surface.current?.contains(active)) ??
    all.find((entry) => !entry.panel) ??
    all[0]
  );
}

const SYNC_LABELS = { saving: "Saving…", saved: "Saved", offline: "Offline" } as const;

export function DocumentEditor({
  pageId,
  initialTitle,
  collabToken,
  userName,
  currentUserId,
  photoUrl,
  subtitle,
  canEdit,
  canComment,
  isCore = false,
  tags,
  allTags,
  iconEmoji: initialIcon = null,
  coverImageUrl: initialCover = null,
  updatedAt,
  focusCommentId,
  isTemplate = false,
  typography: initialTypography = null,
  backlinks = [],
  focusMentionUserId,
  aiEnabled = false,
  canManageAccess = false,
  workspaceType,
  workspaceId = null,
  onEditorReady,
  topBarActions,
  meetingNoteTemplateAction = null,
  rail,
  belowTabs,
  belowTitle,
  leadingTitle,
  dock,
  flat = false,
  onContainerWideChange,
  notebookConversion = null,
  chrome = "inline",
}: {
  pageId: string;
  initialTitle: string;
  collabToken: string | null;
  userName: string;
  currentUserId: string;
  photoUrl?: string | null;
  subtitle?: string | null;
  canEdit: boolean;
  canComment: boolean;
  isCore?: boolean;
  tags: DocTag[];
  allTags: DocTag[];
  iconEmoji?: string | null;
  coverImageUrl?: string | null;
  updatedAt?: string | null;
  // When true, the page is a template (shown in "Start from template" picker).
  isTemplate?: boolean;
  // Per-page display prefs (⋯ menu, Page style) — null renders defaults.
  typography?: PageTypography | null;
  // When set (arriving from a comment-mention notification), open the comments
  // panel and scroll to this comment.
  focusCommentId?: string;
  // Pages that link TO this page via a @pageMention node.
  backlinks?: BacklinkPage[];
  // When set (arriving from an @-mention notification), scroll to and flash the
  // first mention chip for that user once the collab doc syncs.
  focusMentionUserId?: string;
  // Viewer may manage this document's sharing (open the Share dialog). True for
  // the doc's manager on any workspace type — creator/Core on a lab doc, project
  // staff, the note owner, an instructor, or a Full-access grantee.
  canManageAccess?: boolean;
  // Workspace the page lives in — drives the Share dialog's per-workspace copy
  // (lab-access toggle, base-access line) and the "Move to…" picker's current
  // location.
  workspaceType: string;
  workspaceId?: string | null;
  // True when the server has an AI provider key configured — shows the AI slash items.
  aiEnabled?: boolean;
  // Hands the live editor to the host page, for surfaces outside the editor
  // that write into the doc (meeting recording).
  onEditorReady?: (editor: DocEditorInstance) => void;
  topBarActions?: ReactNode;
  // When this page is a template page and the viewer may bind it, the ⋯ menu
  // offers the matching meeting-note-template action (specs/meeting-notes-model.md
  // §1). Null/undefined = viewer has neither right, so the action is hidden.
  meetingNoteTemplateAction?:
    | { scope: "project"; projectName: string; active: boolean }
    | { scope: "lab"; current: MeetingNoteType | null }
    | null;
  // The Recording rail's content (specs/archive/meeting-recording-rail.md): sticky
  // in the wide comments column, or inside ui/Drawer on a narrow one. Omit
  // (or pass open: false) when there's nothing to show. `live` suppresses
  // the Drawer on a narrow canvas — recording/stopping never render in a
  // blocking surface, since people type notes while they run.
  rail?: { node: ReactNode; open: boolean; onClose: () => void; live?: boolean; label?: string };
  // Sticks to the top of the paper card, above the cover and title.
  belowTabs?: ReactNode;
  // Renders inside the article between the title and the body — the meeting
  // note's who's-here strip.
  belowTitle?: ReactNode;
  // Renders in the title's row, to the left of the title, which shifts right
  // to make room — the notebook rail's open button.
  leadingTitle?: ReactNode;
  // A floating toolbar at the foot of the note — the meeting recorder's dock.
  dock?: ReactNode;
  // The meeting-note surface: no paper card, left-aligned article, panels
  // that push instead of cover.
  flat?: boolean;
  // Reports the ≥ 1150px check back to the host — DocumentEditor is the only
  // component that measures it, but the route's top-bar Record button needs
  // to know too (narrow canvases answer a live recording with a Popover
  // instead of toggling the rail).
  onContainerWideChange?: (wide: boolean) => void;
  // Set when this plain document can become a notebook's first tab; the ⋯ menu
  // then offers "Convert to notebook", filed in the folder the document is in.
  notebookConversion?: { parentPageId: string | null } | null;
  // inline: own sticky toolbar. pageBar / panel: status, Share and the menu
  // entries go to the surrounding header instead (page-bar-slot).
  chrome?: "inline" | "pageBar" | "panel";
}) {
  const pageBarSlot = usePageBarSlot();
  const inPageBar = chrome === "pageBar" && pageBarSlot;
  const inPanel = chrome === "panel" && pageBarSlot;
  const docked = inPageBar || inPanel;
  const revalidator = useRevalidator();
  const navigate = useNavigate();
  // Editor instance captured via onEditorReady — used for the Import Markdown action.
  const editorRef = useRef<DocEditorInstance | null>(null);
  // Hidden file input for the Import Markdown menu action.
  const mdImportInputRef = useRef<HTMLInputElement | null>(null);
  const [importingMarkdown, setImportingMarkdown] = useState(false);
  // FIX 5: title is uncontrolled — we never feed state back into the DOM while
  // the h1 is focused, which prevents caret-at-0 "backwards typing" caused by
  // React re-rendering contentEditable with the controlled value on every input.
  // pendingTitle ref tracks the latest text for the debounced save; the DOM is
  // the single source of truth while the user is typing.
  const [savingTitle, setSavingTitle] = useState(false);
  const [syncState, setSyncState] = useState<DocSyncState | null>(null);
  const pendingTitleRef = useRef(initialTitle);
  const titleFocusedRef = useRef(false);
  const [historyOpen, setHistoryOpen] = useState(false);
  const [moreMenuOpen, setMoreMenuOpen] = useState(false);
  const [accessOpen, setAccessOpen] = useState(false);
  const [tocOpen, setTocOpen] = useState(false);
  const [moveOpen, setMoveOpen] = useState(false);
  const toast = useToast();
  const docProjectId = workspaceType === "Project" ? workspaceId : null;
  const taskProjects = useTaskProjects(canEdit);
  const docOfferingId = workspaceType === "EducationOffering" ? workspaceId : null;
  const taskBlock = useMemo(
    () => taskBlockConfig(taskProjects, docProjectId, docOfferingId),
    [taskProjects, docProjectId, docOfferingId],
  );
  const moveDestinations = useDriveDestinations({
    enabled: moveOpen,
    movingIds: [pageId],
    onError: () => {
      toast.error("Couldn't load destinations.");
      setMoveOpen(false);
    },
  });
  const movePage = useMovePage({
    pageId,
    title: initialTitle,
    current: { type: workspaceType, id: workspaceId },
    rows: moveDestinations.rows,
    onMoved: () => {
      setMoveOpen(false);
      revalidator.revalidate();
    },
  });
  const [templateImportOpen, setTemplateImportOpen] = useState(false);
  // Optimistic local reflection of isTemplate — revalidator syncs server truth.
  const [templateMarked, setTemplateMarked] = useState(isTemplate);
  // Optimistic local reflection of the meeting-note-template binding this
  // page carries, if any — revalidator syncs server truth.
  const [projectMeetingNoteActive, setProjectMeetingNoteActive] = useState(
    meetingNoteTemplateAction?.scope === "project" ? meetingNoteTemplateAction.active : false,
  );
  const [labMeetingNoteDefault, setLabMeetingNoteDefaultState] = useState<MeetingNoteType | null>(
    meetingNoteTemplateAction?.scope === "lab" ? meetingNoteTemplateAction.current : null,
  );
  const [backlinksOpen, setBacklinksOpen] = useState(false);
  const backlinksRef = useRef<HTMLDivElement | null>(null);
  // Find & replace bar state.
  const [findOpen, setFindOpen] = useState(false);
  const [findInitialQuery, setFindInitialQuery] = useState("");
  // Live editor instance captured via onEditorReady — needed to pass to FindReplaceBar.
  // Using `any` here keeps this file free of BlockNote type imports.
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const liveEditorRef = useRef<any>(null);
  const [locallyEdited, setLocallyEdited] = useState(false);
  // The top bar's controls draw from the shared page chrome. Without this the
  // document was the last surface still wearing the brand shell's dress — 6px
  // corners, 14px glyphs and a coral "on" state — beside os pages that had all
  // moved to the design's roomier pills and its accent.
  const { actionIcon, popover, pageTitle, bodyText } = useOsChrome();
  // A box exactly as tall as the title's first line (same type classes, one of
  // its own line heights: 1lh), so what sits beside the title stays centered
  // on line one even when the title wraps, whatever the typography setting.
  const titleLineBox = cn(pageTitle, "doc-title flex h-[1lh] shrink-0 items-center leading-tight");
  const headerBtn = (active = false) => (docked ? pageBarTextButton(active) : buttonClasses("secondary"));
  // Page style (the ⋯ menu's last section): per-page font / small-text /
  // full-width, persisted on Page.typography via the API route.
  // Optimistic local state — the revalidator syncs server truth.
  const [typo, setTypo] = useState<PageTypography>(
    initialTypography ?? DEFAULT_TYPOGRAPHY,
  );

  async function saveTypography(next: PageTypography) {
    setTypo(next);
    try {
      await fetch(`/api/pages/${pageId}/typography`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify(next),
      });
    } catch {
      // Keep the optimistic value; the next load resyncs from the server.
    }
  }

  // ⌘F / Ctrl-F — open find bar when focus is inside the doc surface.
  // We attach to the document-level keydown so it fires regardless of which
  // child element has focus, but only when the event target is inside the
  // doc surface (bodyRef or its ancestors in this component).
  const docSurfaceRef = useRef<HTMLDivElement | null>(null);
  useEffect(() => {
    const onKeyDown = (e: globalThis.KeyboardEvent) => {
      if (!isFindShortcut(e)) return;
      // Only intercept when the focused element is inside the doc surface.
      const surface = docSurfaceRef.current;
      if (!surface) return;
      const active = document.activeElement;
      // The doc surface itself, the title, or the editor body.
      if (!surface.contains(active)) return;
      e.preventDefault();
      // Pre-fill with the editor's current text selection if any.
      let selText = "";
      const view = liveEditorRef.current?.prosemirrorView;
      if (view) {
        const { from, to } = view.state.selection;
        if (from !== to) {
          selText = view.state.doc.textBetween(from, to);
        }
      }
      setFindInitialQuery(selText);
      setFindOpen(true);
    };
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, []);

  const hasHistory = !!collabToken;
  useEffect(() => {
    if (!hasHistory) return;
    const entry = { surface: docSurfaceRef, panel: chrome === "panel" };
    historyEditors.add(entry);
    const onKeyDown = (e: globalThis.KeyboardEvent) => {
      if (!isVersionHistoryShortcut(e) || pickHistoryEditor(document.activeElement) !== entry) return;
      e.preventDefault();
      setHistoryOpen(true);
    };
    document.addEventListener("keydown", onKeyDown);
    return () => {
      historyEditors.delete(entry);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [hasHistory, chrome]);

  const threadCount = useDocThreadCount(pageId);

  // ── Rail (wide-screen comments column) ───────────────────────────────────
  // canvasContainerRef: the flex row that holds the paper + rail.
  const canvasContainerRef = useRef<HTMLDivElement | null>(null);
  // paperCardRef: the bg-card paper element (also used as the rail's canvasRef).
  const paperCardRef = useRef<HTMLDivElement | null>(null);
  const [dockSpan, setDockSpan] = useState<{ left: number; width: number } | null>(null);
  useEffect(() => {
    const el = paperCardRef.current;
    if (!dock || !el) return;
    const measure = () => {
      const r = el.getBoundingClientRect();
      setDockSpan((prev) => (prev && prev.left === r.left && prev.width === r.width ? prev : { left: r.left, width: r.width }));
    };
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    window.addEventListener("resize", measure);
    return () => {
      ro.disconnect();
      window.removeEventListener("resize", measure);
    };
  }, [dock]);


  // Whether the container is wide enough for the rail (≥ 1150px; a flat
  // meeting note gives up width sooner so the panel pushes, not covers).
  const [containerWide, setContainerWide] = useState(false);
  const wideAt = flat ? 760 : 1150;

  useEffect(() => {
    const el = canvasContainerRef.current;
    if (!el) return;
    const ro = new ResizeObserver((entries) => {
      const w = entries[0]?.contentRect.width ?? el.offsetWidth;
      setContainerWide(w >= wideAt);
    });
    ro.observe(el);
    // Seed immediately without waiting for a resize event.
    setContainerWide(el.offsetWidth >= wideAt);
    return () => ro.disconnect();
  }, [wideAt]);

  useEffect(() => {
    onContainerWideChange?.(containerWide);
  }, [containerWide, onContainerWideChange]);

  // Comments live in the right-hand rail on a wide container and at the foot of
  // the document otherwise. The top-bar toggle hides both surfaces at once, for
  // readers who want the page without the margin chatter.
  // Google Docs' rule: the margin column is not part of the page until
  // someone comments. With nothing to show, the rail, the foot panel and the
  // top bar's toggle all stand down — a comment starts from the text itself
  // (select → Comment), not from an empty column.
  const hasComments = threadCount > 0;
  const [commentsOpen, setCommentsOpen] = useState(true);
  const commentsWantColumn = commentsOpen && containerWide && hasComments;

  // Recording rail (specs/archive/meeting-recording-rail.md "Wiring"): the column
  // renders whenever comments want it OR the rail is open. While the rail is
  // open, a two-tab header switches the column between Comments and
  // Recording when both exist; Recording wins by default on open (it just
  // took over the column), and the comments portal is suppressed whichever
  // tab Recording occupies, so FloatingThreadController takes over for marks.
  const railOpen = Boolean(rail?.open);
  const [railTab, setRailTab] = useState<"comments" | "recording">("recording");
  useEffect(() => {
    if (railOpen) setRailTab("recording");
  }, [railOpen]);
  const showRecordingInColumn = containerWide && railOpen && (!hasComments || railTab === "recording");
  const commentsInColumn = commentsWantColumn && (!railOpen || railTab === "comments");
  const railVisible = commentsInColumn;
  const showColumn = containerWide && (commentsWantColumn || railOpen);

  // The Recording rail is sticky with its own scroll; the comments rail
  // scrolls with the paper for margin alignment (DocCommentsRail's cards are
  // absolutely positioned against the paper's scroll position) — so the
  // sticky top offset has to clear the actual rendered top-bar height, not a
  // guess, and only applies while Recording occupies the column.
  const topBarRef = useRef<HTMLDivElement | null>(null);
  const [topBarHeight, setTopBarHeight] = useState(0);
  useEffect(() => {
    const el = topBarRef.current;
    if (!el) return;
    const ro = new ResizeObserver((entries) => setTopBarHeight(entries[0]?.contentRect.height ?? el.offsetHeight));
    ro.observe(el);
    setTopBarHeight(el.offsetHeight);
    return () => ro.disconnect();
  }, []);

  const stickyTop = inPageBar ? `var(${SHELL_HEADER_VAR}, 0px)` : inPanel ? "0px" : `${topBarHeight}px`;

  const RAIL_TARGET_ID = "doc-comments-rail";

  // Page chrome — optimistic local state, persisted via the documents API.
  const [iconEmoji, setIconEmoji] = useState<string | null>(initialIcon);
  const [coverImageUrl, setCoverImageUrl] = useState<string | null>(initialCover);
  const [wordCount, setWordCount] = useState(0);
  const [headings, setHeadings] = useState<TocHeading[]>([]);

  const documentName = pageDocName(pageId);

  // Deep-link: when rail is visible, select the thread there; otherwise open dropdown.
  useEffect(() => {
    if (!focusCommentId) return;
    // Both surfaces are always mounted now — the rail when wide, the inline
    // panel at the foot otherwise — so a deep link only has to scroll, not open.
  }, [focusCommentId, containerWide]);

  // Deep-link: ?mention=<userId> — poll for the first mention chip for that
  // user, scroll it into view, and briefly flash it. Mirrors the comment deep-
  // link pattern from DocCommentsRail (up to 40 × 250 ms = 10 s of polling so
  // the collab doc has time to sync before we give up).
  const mentionFocusedRef = useRef<string | null>(null);
  useEffect(() => {
    if (!focusMentionUserId || mentionFocusedRef.current === focusMentionUserId) return;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let tries = 0;
    const attempt = () => {
      const el = document.querySelector<HTMLElement>(
        `[data-mention-id="${CSS.escape(focusMentionUserId)}"]`,
      );
      if (el) {
        mentionFocusedRef.current = focusMentionUserId;
        el.scrollIntoView({ behavior: "smooth", block: "center" });
        el.classList.add("dali-mention-flash");
        setTimeout(() => el.classList.remove("dali-mention-flash"), 1500);
      } else if (++tries < 40) {
        timer = setTimeout(attempt, 250);
      }
    };
    attempt();
    return () => { if (timer) clearTimeout(timer); };
  }, [focusMentionUserId]);

  async function savePageMeta(patch: { iconEmoji?: string | null; coverImageUrl?: string | null }) {
    if (patch.iconEmoji !== undefined) setIconEmoji(patch.iconEmoji);
    if (patch.coverImageUrl !== undefined) setCoverImageUrl(patch.coverImageUrl);
    try {
      await fetch(`/api/documents/${pageId}`, {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(patch),
      });
      revalidator.revalidate();
    } catch (err) {
      console.error("[document] failed to save page metadata", err);
    }
  }

  async function duplicateDoc() {
    setMoreMenuOpen(false);
    const res = await fetch(`/api/pages/${pageId}/duplicate`, {
      method: "POST",
      credentials: "include",
    });
    if (!res.ok) return;
    const { id } = (await res.json()) as { id: string };
    navigate(`/documents/${id}`);
  }

  async function convertToNotebook() {
    setMoreMenuOpen(false);
    const title = titleRef.current?.textContent?.trim() || initialTitle;
    const created = await sendJson<{ id: string }>(
      createNotebookRequest({
        title,
        workspaceType: workspaceType,
        workspaceId: workspaceId ?? null,
        parentPageId: notebookConversion?.parentPageId ?? null,
      }),
    );
    if (!created.ok || !created.data) {
      toast.error(created.error ?? "Couldn't create the notebook");
      return;
    }
    const added = await sendJson(notebookRequest(created.data.id, { intent: "add-page", pageId }));
    if (!added.ok) {
      toast.error(added.error ?? "Couldn't add this document to the notebook");
      void fetch(`/api/documents/${created.data.id}?ifEmpty=1`, { method: "DELETE", credentials: "include" });
      return;
    }
    navigate(`/documents/${created.data.id}`);
  }

  async function toggleTemplate() {
    const next = !templateMarked;
    setTemplateMarked(next);
    setMoreMenuOpen(false);
    await fetch(`/api/pages/${pageId}/template`, {
      method: "POST",
      credentials: "include",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ intent: "setTemplate", isTemplate: next }),
    });
    revalidator.revalidate();
  }

  async function toggleProjectMeetingNoteTemplate() {
    const next = !projectMeetingNoteActive;
    setProjectMeetingNoteActive(next);
    setMoreMenuOpen(false);
    await fetch(`/api/pages/${pageId}/template`, {
      method: "POST",
      credentials: "include",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ intent: "setProjectMeetingNoteTemplate", active: next }),
    });
    revalidator.revalidate();
  }

  async function applyLabMeetingNoteDefault(next: MeetingNoteType | null) {
    const meetingType = next ?? labMeetingNoteDefault;
    if (!meetingType) return;
    setLabMeetingNoteDefaultState(next);
    await fetch(`/api/pages/${pageId}/template`, {
      method: "POST",
      credentials: "include",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ intent: "setLabMeetingNoteDefault", meetingType, active: next !== null }),
    });
    revalidator.revalidate();
  }

  // Debounced title save — fires at most once per 800ms burst.
  const titleTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => () => { if (titleTimer.current) clearTimeout(titleTimer.current); }, []);

  // FIX 5: read textContent from the DOM directly (not React state) to avoid
  // feeding state back into the controlled h1 which resets the caret to 0.
  function scheduleTitleSave(text: string) {
    pendingTitleRef.current = text;
    setLocallyEdited(true);
    if (titleTimer.current) clearTimeout(titleTimer.current);
    titleTimer.current = setTimeout(() => {
      const trimmed = pendingTitleRef.current.trim();
      if (trimmed) void persistTitle(trimmed);
    }, 800);
  }

  async function persistTitle(trimmed: string) {
    setSavingTitle(true);
    try {
      await fetch(`/api/documents/${pageId}`, {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ title: trimmed }),
      });
      revalidator.revalidate();
      if (typeof window !== "undefined") {
        window.parent.postMessage(
          { type: "dali:documentTitleChanged", pageId, title: trimmed },
          window.location.origin,
        );
      }
    } finally {
      setSavingTitle(false);
    }
  }

  function renameFromCrumb(name: string) {
    pendingTitleRef.current = name;
    if (titleRef.current) titleRef.current.textContent = name;
    return persistTitle(name);
  }

  // FIX 5: Set the h1 DOM text once on mount and when pageId changes (cross-tab
  // navigation). When NOT focused, also accept external title updates (e.g. from
  // message). Never write to the DOM while the user is typing — doing
  // so resets the caret to offset 0.
  useLayoutEffect(() => {
    if (titleRef.current) {
      titleRef.current.textContent = initialTitle;
      pendingTitleRef.current = initialTitle;
    }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pageId]);

  const bodyRef = useRef<HTMLDivElement | null>(null);

  // ToC jump — ordinals from the block tree, re-resolved on live DOM.
  const jumpToHeading = useCallback((ordinal: number) => {
    const root = bodyRef.current;
    if (!root) return;
    const headingEls = Array.from(
      root.querySelectorAll('[data-content-type="heading"]'),
    ).filter((el) => Number(el.getAttribute("data-level") ?? "1") <= 3);
    headingEls[ordinal]?.scrollIntoView({ behavior: "smooth", block: "start" });
  }, []);

  // Title contenteditable ref — needed to focus from the editor's back-tab.
  const titleRef = useRef<HTMLHeadingElement | null>(null);

  // "Enter" in the title moves focus into the first editor block.
  function onTitleKeyDown(e: KeyboardEvent<HTMLHeadingElement>) {
    if (e.key === "Enter") {
      e.preventDefault();
      // Focus the BlockNote editor's first block. BlockNote's root div carries
      // [data-bn-editor] or we just target the .ProseMirror element it renders.
      const editorEl = bodyRef.current?.querySelector<HTMLElement>(
        "[contenteditable='true']",
      );
      editorEl?.focus();
    }
  }

  // Imports (Markdown file, template) replace an empty doc or append to an
  // existing one.
  function insertImportedBlocks(
    newBlocks: Parameters<DocEditorInstance["replaceBlocks"]>[1],
  ) {
    if (editorRef.current) appendBlocks(editorRef.current, newBlocks);
  }

  async function handleMarkdownImport(file: File) {
    if (importingMarkdown) return;
    setImportingMarkdown(true);
    try {
      await importMarkdownFile<Parameters<typeof insertImportedBlocks>[0][number]>(pageId, file, {
        fetch: window.fetch.bind(window),
        insert: (blocks) => insertImportedBlocks(stripBlockIds(blocks) as Parameters<typeof insertImportedBlocks>[0]),
        toast,
      });
    } finally {
      setImportingMarkdown(false);
    }
  }

  // ⋯ More menu dismiss on outside click.
  const moreMenuRef = useRef<HTMLDivElement | null>(null);
  useEffect(() => {
    if (!moreMenuOpen) return;
    const onDown = (e: MouseEvent) => {
      if (moreMenuRef.current && !moreMenuRef.current.contains(e.target as Node)) {
        setMoreMenuOpen(false);
      }
    };
    document.addEventListener("mousedown", onDown);
    return () => document.removeEventListener("mousedown", onDown);
  }, [moreMenuOpen]);

  useEffect(() => {
    if (!backlinksOpen) return;
    const onDown = (e: MouseEvent) => {
      if (backlinksRef.current && !backlinksRef.current.contains(e.target as Node)) {
        setBacklinksOpen(false);
      }
    };
    document.addEventListener("mousedown", onDown);
    return () => document.removeEventListener("mousedown", onDown);
  }, [backlinksOpen]);

  const editedLabel = locallyEdited
    ? "Edited just now"
    : updatedAt
      ? `Edited ${relativeTime(updatedAt)}`
      : null;

  // ── Top bar ───────────────────────────────────────────────────────────────
  const row = (
    key: string,
    icon: ReactNode,
    label: ReactNode,
    onSelect: () => void,
    shortcut?: string,
  ) =>
    docked ? (
      <Menu.Item key={key} icon={icon} shortcut={shortcut} onSelect={onSelect}>
        {label}
      </Menu.Item>
    ) : (
      <button
        key={key}
        type="button"
        onClick={() => { onSelect(); setMoreMenuOpen(false); }}
        className="flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left text-foreground hover:bg-muted"
      >
        <span className="shrink-0 text-muted-foreground">{icon}</span>
        {label}
      </button>
    );
  const smallIcon = "h-3.5 w-3.5";

  const overflowRows = (
    <>
      {docked && headings.length > 0 && row("contents", <List className={smallIcon} />, "Contents", () => setTocOpen(true))}
      {inPanel && hasComments && row(
        "comments",
        <MessageSquare className={smallIcon} />,
        commentsOpen ? "Hide comments" : "Show comments",
        () => setCommentsOpen((o) => !o),
      )}
      {row("find", <Search className={smallIcon} />, <>Find &amp; replace</>, () => { setFindInitialQuery(""); setFindOpen(true); }, docked ? FIND_SHORTCUT : undefined)}
      {collabToken && row("history", <History className={smallIcon} />, "Version history", () => setHistoryOpen(true), docked ? VERSION_HISTORY_SHORTCUT : undefined)}
      {row("duplicate", <Copy className={smallIcon} />, "Duplicate", () => void duplicateDoc())}
      {row("reveal", <FolderSearch className={smallIcon} />, "Reveal in Drive", () => window.location.assign(revealInDriveHref(pageId)))}
      {canManageAccess && row("move", <FolderInput className={smallIcon} />, "Move to…", () => setMoveOpen(true))}
      {notebookConversion && row("notebook", <BookOpen className={smallIcon} />, "Convert to notebook", () => void convertToNotebook())}
      {canEdit && row("template", <LayoutTemplate className={smallIcon} />, templateToggleLabel(templateMarked, workspaceType), () => void toggleTemplate())}
      {templateMarked && meetingNoteTemplateAction?.scope === "project" && row(
        "project-template",
        <LayoutTemplate className={smallIcon} />,
        projectMeetingNoteActive
          ? `In use for ${meetingNoteTemplateAction.projectName}'s meeting notes`
          : `Use for ${meetingNoteTemplateAction.projectName}'s meeting notes`,
        () => void toggleProjectMeetingNoteTemplate(),
      )}
            {templateMarked && meetingNoteTemplateAction?.scope === "lab" && (
              <div className="flex flex-col gap-1 px-2 py-1.5">
                <span className="text-xs text-muted-foreground">Lab default for meeting notes</span>
                <Select
                  value={labMeetingNoteDefault ?? "none"}
                  onChange={(v) =>
                    void applyLabMeetingNoteDefault(v === "none" ? null : (v as MeetingNoteType))
                  }
                  options={labMeetingNoteDefaultOptions(meetingNoteTemplateAction.current)}
                  ariaLabel="Lab default for meeting notes"
                />
              </div>
            )}
      {docked && DOWNLOAD_FORMATS.map((f) =>
        row(`download-${f.format}`, <FileDown className={smallIcon} />, `Download ${f.label}`, () =>
          window.location.assign(`/documents/${pageId}/export?format=${f.format}`),
        ),
      )}
      {row("print", <Printer className={smallIcon} />, "Print / Save as PDF", () => window.print())}
      {canEdit && row("import-md", <Upload className={smallIcon} />, importingMarkdown ? "Importing…" : "Import Markdown", () => { if (!importingMarkdown) mdImportInputRef.current?.click(); })}
      {canEdit && row("import-template", <LayoutTemplate className={smallIcon} />, "Import template", () => setTemplateImportOpen(true))}
            {canEdit && (
              <>
                <div className="my-1 border-t border-border" />
                <div className="px-2 pb-1.5 pt-1 text-xs text-muted-foreground">Page style</div>
            <div className="grid grid-cols-3 gap-1">
              {(
                [
                  { key: "default", label: "Default", preview: "font-sans" },
                  { key: "serif", label: "Serif", preview: "font-serif" },
                  { key: "mono", label: "Mono", preview: "font-mono" },
                ] as const
              ).map((f) => (
                <button
                  key={f.key}
                  type="button"
                  onClick={() => void saveTypography({ ...typo, font: f.key })}
                  aria-pressed={typo.font === f.key}
                  className={cn(
                    "rounded-md border px-1 py-1.5 text-center transition-colors",
                    typo.font === f.key
                      ? "border-os-accent-ink/40 bg-os-accent-ink/10"
                      : "border-border hover:bg-muted",
                  )}
                >
                  <span className={`block text-lg leading-none text-foreground ${f.preview}`}>
                    Ag
                  </span>
                  <span className="mt-1 block text-xs text-muted-foreground">
                    {f.label}
                  </span>
                </button>
              ))}
            </div>
            <div className="my-2 border-t border-border" />
            <TypographyToggle
              label="Small text"
              checked={typo.smallText}
              onToggle={() =>
                void saveTypography({ ...typo, smallText: !typo.smallText })
              }
            />
            <TypographyToggle
              label="Full width"
              checked={typo.fullWidth}
              onToggle={() =>
                void saveTypography({ ...typo, fullWidth: !typo.fullWidth })
              }
            />
            <TypographyToggle
              label="Nesting guides"
              checked={typo.nestingGuides}
              onToggle={() =>
                void saveTypography({
                  ...typo,
                  nestingGuides: !typo.nestingGuides,
                })
              }
            />
              </>
            )}
            <div className="my-1 border-t border-border" />
            <div className="px-2 py-1.5 text-muted-foreground text-xs tabular-nums">
              {wordCount} {wordCount === 1 ? "word" : "words"}
            </div>
    </>
  );

  const SYNC_ICONS = {
    saving: <Loader2 className={cn(actionIcon, "animate-spin")} />,
    saved: <Check className={actionIcon} />,
    offline: <CloudOff className={actionIcon} />,
  } as const;

  const statusNodes = (
    <>
      {editedLabel && (
        <span className="shrink-0 hidden sm:inline">{editedLabel}</span>
      )}
      {savingTitle && <Spinner label="Saving" size="sm" />}
      {syncState && docked && (
        <Tooltip content={SYNC_LABELS[syncState]}>
          <span
            data-testid="doc-sync-status"
            tabIndex={0}
            className={cn("shrink-0 inline-flex items-center", syncState === "offline" && "mr-1.5 text-os-amber")}
          >
            {SYNC_ICONS[syncState]}
            <span className="sr-only">{SYNC_LABELS[syncState]}</span>
          </span>
        </Tooltip>
      )}
      {syncState && !docked && (
        <span
          data-testid="doc-sync-status"
          className="shrink-0 inline-grid"
          title={
            syncState === "offline"
              ? "You're offline — changes are saved on this device and will sync when you reconnect."
              : syncState === "saving"
                ? "Syncing your changes…"
                : "All changes saved"
          }
        >
          {(["saving", "saved", "offline"] as const).map((state) => (
            <span
              key={state}
              aria-hidden={state !== syncState}
              className={cn(
                "[grid-area:1/1] inline-flex items-center gap-1",
                state !== syncState && "invisible",
                state === "offline" && "text-os-amber",
              )}
            >
              {SYNC_ICONS[state]} <span className={state === "saved" ? "sr-only" : "hidden sm:inline"}>{SYNC_LABELS[state]}</span>
            </span>
          ))}
        </span>
      )}

    </>
  );

  const shareButton = canManageAccess && (inPageBar ? <PageBarShareButton onClick={() => setAccessOpen(true)} /> : (
    <button
      type="button"
      onClick={() => setAccessOpen(true)}
      aria-label="Share"
      className={headerBtn()}
    >
      <Users className={actionIcon} />
      <span className="hidden sm:inline">Share</span>
    </button>
  ));

  const commentsToggle = hasComments && (
    <Tooltip content={commentsOpen ? "Hide comments" : "Show comments"}>
      <button
        type="button"
        onClick={() => setCommentsOpen((o) => !o)}
        aria-pressed={commentsOpen}
        aria-label={commentsOpen ? "Hide comments" : "Show comments"}
        className={headerBtn(commentsOpen)}
      >
        <MessageSquare className={actionIcon} />
      </button>
    </Tooltip>
  );

  const topBar = inPageBar ? (
    <>
      <PageBarPortal slot="status">
        <div className="flex items-center gap-1 text-sm text-os-muted">{statusNodes}</div>
      </PageBarPortal>
      <PageBarPortal slot="presence">
        <PresenceBar />
      </PageBarPortal>
      <PageBarPortal slot="actions">
        <div ref={topBarRef} className="flex items-center gap-1 text-sm text-os-muted">
          {commentsToggle}
          {topBarActions}
          {shareButton}
        </div>
      </PageBarPortal>
    </>
  ) : inPanel ? (
    <div ref={topBarRef} className="flex items-center justify-end gap-1 text-sm text-muted-foreground">
      {statusNodes}
      <PresenceBar />
      {topBarActions}
      {shareButton}
    </div>
  ) : (
    <div ref={topBarRef} className={cn("doc-topbar flex items-center gap-2 py-2", bodyText)}>
      {statusNodes}
      <div className="flex-1" />
      <PresenceBar />
      <DocToc headings={headings} onJump={jumpToHeading} />

      {commentsToggle}

      {topBarActions}

      {shareButton}

      <Menu
        align="right"
        ariaLabel="Download"
        trigger={
          <button type="button" aria-label="Download" className={headerBtn()}>
            <Download className={actionIcon} />
            <span className="hidden sm:inline">Download</span>
          </button>
        }
      >
        {DOWNLOAD_FORMATS.map((f) => (
          <Menu.Item
            key={f.format}
            icon={<FileDown className="h-3.5 w-3.5" />}
            onSelect={() => window.location.assign(`/documents/${pageId}/export?format=${f.format}`)}
          >
            {f.label}
          </Menu.Item>
        ))}
      </Menu>

      <div ref={moreMenuRef} className="relative">
        <button
          type="button"
          onClick={() => setMoreMenuOpen((o) => !o)}
          aria-haspopup="true"
          aria-expanded={moreMenuOpen}
          aria-label="More options"
          className={headerBtn(moreMenuOpen)}
        >
          <MoreHorizontal className={actionIcon} />
        </button>
        {moreMenuOpen && (
          <div className={cn("absolute right-0 mt-1 w-56 max-w-[calc(100vw-1rem)] p-1 text-sm", Z.chrome, popover)}>
            {overflowRows}
          </div>
        )}
      </div>
    </div>
  );

  const tocDialog = (
    <Modal open={tocOpen} onClose={() => setTocOpen(false)} labelledBy="doc-toc-title">
      <ModalHeader titleId="doc-toc-title" title="Contents" onClose={() => setTocOpen(false)} className="mb-1" />
      <div className="max-h-80 overflow-y-auto">
        {headings.map((h) => (
          <button
            key={h.ordinal}
            type="button"
            onClick={() => {
              jumpToHeading(h.ordinal);
              setTocOpen(false);
            }}
            style={{ paddingLeft: `${(h.level - 1) * 12 + 8}px` }}
            className="block w-full truncate rounded-md py-1 pr-2 text-left text-sm text-foreground hover:bg-muted"
          >
            {h.text || "Untitled heading"}
          </button>
        ))}
      </div>
    </Modal>
  );

  // ── Paper canvas ──────────────────────────────────────────────────────────
  // SMALL B: bg-page tint token for light-mode canvas contrast (mirrors dark)
  const canvas = (
    <div
      ref={canvasContainerRef}
      className={cn(
        "doc-canvas-outer flex pb-12",
        flat ? "gap-4 pt-2" : "gap-6 pt-4",
        // A flat meeting note hugs the left and keeps its panel beside the
        // article instead of parking it at the far edge of a wide screen.
        flat ? "justify-start" : "justify-center",
        !inPanel && "bg-page",
      )}
    >
      {/* Paper card — shrinks to make room for the rail when wide */}
      <div
        ref={paperCardRef}
        className={`doc-canvas ${inPanel || flat ? "" : "rounded-xl border border-border bg-card"} ${
          flat
            ? "min-w-0 w-full max-w-[1000px]"
            : showColumn
              ? "flex-1 min-w-0"
              : typo.fullWidth
                ? "w-full"
                : "w-full max-w-[1400px]"
        }${typo.font !== "default" ? ` doc-canvas--${typo.font}` : ""}${
          typo.smallText ? " doc-canvas--small" : ""
        }${typo.nestingGuides ? " doc-canvas--guides" : ""}${inPanel ? " doc-canvas--panel" : ""}`}
      >
        {belowTabs && (
          <div
            className={cn("sticky overflow-hidden rounded-t-xl", Z.sticky, flat ? "bg-[var(--color-page)]" : "bg-card")}
            style={{ top: stickyTop }}
          >
            {belowTabs}
          </div>
        )}

        {/* Cover lives at the top edge of the canvas, full-bleed.
            FIX 6: Only render PageCover here when a cover IS set (so it shows
            the image + change/remove controls). When no cover, the hover-reveal
            row below owns the "Add cover" affordance — rendering PageCover here
            with no cover would produce a second "Add cover" button. */}
        {coverImageUrl && (
          <PageCover
            coverImageUrl={coverImageUrl}
            canEdit={canEdit}
            onChange={(url) => savePageMeta({ coverImageUrl: url })}
          />
        )}

        {/* Chosen, not layered: cn doesn't resolve conflicting utilities, so
            an override would lose to the sm: padding by stylesheet order.
            A flat meeting note starts at the canvas edge with a short top. */}
        <div className={inPanel ? "px-1 pt-6 pb-6" : flat ? "w-full px-0 pt-2 pb-6" : "px-4 sm:px-7 pt-12 pb-6"}>
          {/* Hover-reveal row: icon · Add icon · Add cover · Add tag
              The header/title block's left padding matches the .bn-editor
              drag-handle gutter (54px in BlockNote's core CSS, 28px in the
              side panel) so title and body text share a left edge. */}
          <div className={cn("group/header relative mb-1 pl-3", inPanel ? "sm:pl-[28px]" : "sm:pl-[54px]")}>
            {/* FIX 6: One source of truth for the icon + cover affordances.
                - When icon IS set: show it always (not in the hover row).
                - When icon is NOT set: show "Add icon" only in the hover row.
                - When cover is NOT set: show "Add cover" only in the hover row.
                The hover-reveal row is always reserved (h-6) so the title does
                not shift when hovering; items appear with opacity transition. */}
            {canEdit && (
              <div className={cn("flex items-center gap-1 h-6 opacity-0 transition-opacity duration-150 group-hover/header:opacity-100 touch:opacity-100", flat ? "mb-4" : "mb-2")}>
                {!iconEmoji && (
                  <PageIconPicker
                    iconEmoji={null}
                    canEdit={true}
                    onChange={(e) => savePageMeta({ iconEmoji: e })}
                  />
                )}
                {!coverImageUrl && (
                  <PageCover
                    coverImageUrl={null}
                    canEdit={true}
                    onChange={(url) => savePageMeta({ coverImageUrl: url })}
                  />
                )}
              </div>
            )}

            {/* Title — FIX 5: rendered uncontrolled (no children re-rendered
                from state) so React never resets textContent mid-keystroke.
                useLayoutEffect seeds DOM text on mount/pageId change. */}
            <div className="flex items-start gap-3">
              {leadingTitle && <div className={cn(titleLineBox, "max-lg:hidden")}>{leadingTitle}</div>}
              {iconEmoji && (
                <div className={titleLineBox}>
                  <PageIconPicker
                    iconEmoji={iconEmoji}
                    canEdit={canEdit}
                    onChange={(e) => savePageMeta({ iconEmoji: e })}
                  />
                </div>
              )}
              {canEdit ? (
                <h1
                  ref={titleRef}
                  contentEditable
                  suppressContentEditableWarning
                  role="textbox"
                  aria-label="Document title"
                  aria-multiline="false"
                  data-placeholder="Untitled"
                  onFocus={() => { titleFocusedRef.current = true; }}
                  onBlur={(e) => {
                    titleFocusedRef.current = false;
                    // Save on blur in addition to the debounce.
                    const text = (e.currentTarget.textContent ?? "").replace(/\n/g, "");
                    scheduleTitleSave(text);
                  }}
                  onInput={(e) => scheduleTitleSave((e.currentTarget.textContent ?? "").replace(/\n/g, ""))}
                  onKeyDown={onTitleKeyDown}
                  className={cn(
                    pageTitle,
                    "doc-title doc-title-editable min-w-0 leading-tight outline-none empty:before:content-[attr(data-placeholder)] empty:before:text-muted-foreground/50",
                  )}
                />
              ) : (
                <h1 className={cn(pageTitle, "doc-title min-w-0 leading-tight select-text")}>
                  {initialTitle}
                </h1>
              )}
            </div>

            {/* Tags row — just below the title */}
            <div className="mt-3">
              <TagPicker
                targetType="doc"
                targetId={pageId}
                applied={tags}
                allTags={allTags}
                canEdit={canManageDocTags(isCore, workspaceType)}
                canCreate={canManageDocTags(isCore, workspaceType)}
                onChange={() => revalidator.revalidate()}
              />
            </div>

            {/* Backlinks affordance — shown only when N > 0 (Notion-style) */}
            {backlinks.length > 0 && (
              <div ref={backlinksRef} className="relative mt-2">
                <button
                  type="button"
                  onClick={() => setBacklinksOpen((o) => !o)}
                  className="inline-flex items-center gap-1.5 rounded-md px-1.5 py-0.5 text-xs text-muted-foreground hover:bg-muted hover:text-foreground transition-colors"
                  aria-expanded={backlinksOpen}
                  aria-label={`${backlinks.length} backlink${backlinks.length === 1 ? "" : "s"}`}
                >
                  <Link className="h-3 w-3 shrink-0" />
                  {backlinks.length} backlink{backlinks.length === 1 ? "" : "s"}
                </button>
                {backlinksOpen && (
                  <div className={cn("absolute left-0 top-full mt-1 w-64 p-1 text-sm", Z.chrome, OS_SURFACE_CLASS)}>
                    {backlinks.map((bl) => (
                      <a
                        key={bl.id}
                        href={`/documents/${bl.id}`}
                        className="flex items-center gap-2 rounded-md px-2 py-1.5 text-foreground hover:bg-muted truncate"
                      >
                        <span className="shrink-0 text-base leading-none">
                          {bl.iconEmoji ?? "📄"}
                        </span>
                        <span className="truncate">{bl.title || "Untitled"}</span>
                      </a>
                    ))}
                  </div>
                )}
              </div>
            )}
          </div>

          {/* Hidden file input for "Import Markdown" ⋯ menu action.
              Accepts .md/.markdown/.txt/.zip; value is reset after each pick so
              selecting the same file twice still triggers onChange. */}
          <input
            ref={mdImportInputRef}
            type="file"
            accept={MARKDOWN_IMPORT_ACCEPT}
            className="hidden"
            onChange={(e) => {
              const file = e.currentTarget.files?.[0];
              e.currentTarget.value = "";
              if (file) handleMarkdownImport(file).catch(console.error);
            }}
          />

          {/* Between the title and the note body — the meeting note's
              who's-here strip lives here, inside the article. */}
          {belowTitle && <div className="mt-4 pl-3 sm:pl-[54px]">{belowTitle}</div>}

          {/* Body */}
          <div className="mt-4 relative" ref={bodyRef}>
            {/* Find & replace bar: floats at the top-right of the document area,
                above the editor, below the top bar. Unmounted when closed so
                cleanup decorations fire via the FindReplaceBar unmount effect. */}
            {findOpen && liveEditorRef.current && (
              <FindReplaceBar
                editor={liveEditorRef.current}
                canEdit={canEdit}
                onClose={() => setFindOpen(false)}
                initialQuery={findInitialQuery}
              />
            )}
            {collabToken ? (
              <DocEditor
                features="document"
                editable={canEdit}
                onEditorReady={(ed) => { editorRef.current = ed; liveEditorRef.current = ed; onEditorReady?.(ed); }}
                taskBlock={taskBlock}
                docProjectId={docProjectId}
                collab={{
                  documentName,
                  token: collabToken,
                  userName,
                  userId: currentUserId,
                }}
                comments={{
                  pageId,
                  currentUserId,
                  canComment,
                  canModerate: isCore,
                  panelOpen: false,
                  panelTargetId: "doc-comments-dropdown",
                  railVisible,
                  railTargetId: RAIL_TARGET_ID,
                  editorContentRef: paperCardRef as RefObject<HTMLElement | null>,
                  focusCommentId,
                }}
                findOpen={findOpen}
                aiEnabled={aiEnabled}
                onWordCountChange={setWordCount}
                onHeadingsChange={setHeadings}
                onSyncStateChange={setSyncState}
                onChange={() => setLocallyEdited(true)}
                placeholder="Write something, or press '/' for commands"
                className={flat ? "min-h-[40vh]" : "min-h-[70vh]"}
              />
            ) : (
              <p className="text-sm text-muted-foreground italic">
                Sign in again to edit this document.
              </p>
            )}

            {/* Empty read state: visible only when read-only + no content yet.
                Word count starts at 0 before the collab doc loads, so we also
                wait for a mounted collab connection (collabToken present). */}
            {!canEdit && collabToken && wordCount === 0 && (
              <p className="mt-12 text-center text-sm text-muted-foreground/60 italic select-none">
                This page is empty.
              </p>
            )}
          </div>
        </div>
      </div>

      {/* Right-hand rail — comments, Recording, or both behind a tab switch
          when both exist (specs/archive/meeting-recording-rail.md "Wiring"). Only
          rendered when the container is wide; a narrow canvas renders the
          Recording rail in a Drawer instead, below. */}
      {showColumn &&
        (showRecordingInColumn || (hasComments && commentsOpen && railOpen) ? (
          <div
            className={cn(
              "dali-doc-rail-container",
              // A flex column, so the panel inside can fill the height it is given.
              showRecordingInColumn && "dali-recording-rail-sticky dali-recording-rail-width flex flex-col",
              showRecordingInColumn && flat &&
                "dali-recording-rail-width-flat rounded-xl border border-border bg-card",
            )}
            // A flat note starts partway down the page, so a full-viewport panel would
            // run off the bottom and scroll the page; this leaves room for what sits above it.
            style={showRecordingInColumn ? { top: stickyTop, height: flat ? `calc(100vh - ${stickyTop} - 7.5rem)` : `calc(100vh - ${stickyTop})` } : undefined}
          >
            {hasComments && commentsOpen && railOpen && (
              <div className="p-2">
                <Tabs
                  label="Rail"
                  size="sm"
                  items={[
                    { label: "Comments", active: railTab === "comments", onClick: () => setRailTab("comments") },
                    { label: rail?.label ?? "Recording", active: railTab === "recording", onClick: () => setRailTab("recording") },
                  ]}
                />
              </div>
            )}
            {showRecordingInColumn && <div className="flex min-h-0 flex-1 flex-col">{rail!.node}</div>}
            {commentsInColumn && (
              <div id={RAIL_TARGET_ID} className="bn-root bn-shadcn flex min-h-0 flex-1 flex-col" aria-label="Comments rail" />
            )}
          </div>
        ) : (
          <div id={RAIL_TARGET_ID} className="dali-doc-rail-container bn-root bn-shadcn" aria-label="Comments rail" />
        ))}
    </div>
  );

  // ── Version history ───────────────────────────────────────────────────────
  const versionHistory = historyOpen && (
    <VersionHistoryPanel
      documentName={documentName}
      canEdit={canEdit}
      onClose={() => setHistoryOpen(false)}
    />
  );

  // Comments at the foot of the document whenever there's no room for the rail.
  const inlineComments = commentsOpen && !containerWide && hasComments && (
    // Centred on the same column as the paper card so the thread list lines up
    // with the text it's about.
    <div className="flex justify-center pb-12">
      <div className={typo.fullWidth ? "w-full" : "w-full max-w-[1400px]"}>
        <DocCommentsPanel
          pageId={pageId}
          currentUserId={currentUserId}
          canComment={canComment}
          open
          onClose={() => {}}
          variant="inline"
        />
      </div>
    </div>
  );

  // Narrow canvas: the Recording rail opens in a Drawer instead of the sticky
  // column — DocumentEditor is the only component that knows containerWide.
  // Live states (recording/stopping) never render here; the top-bar Popover
  // carries those (specs/archive/meeting-recording-rail.md "Wiring").
  const recordingDrawer = rail && !containerWide && !rail.live && (
    <Drawer open={rail.open} onClose={rail.onClose} labelledBy={RECORDING_RAIL_TITLE_ID} width={360}>
      {rail.node}
    </Drawer>
  );

  const dockLayer = dock && dockSpan && (
    <div
      className={`pointer-events-none fixed bottom-5 ${Z.chrome} flex justify-center px-4`}
      style={{ left: dockSpan.left, width: dockSpan.width }}
    >
      {dock}
    </div>
  );

  const body = (
    <div ref={docSurfaceRef} className={`doc-surface flex flex-col${flat ? "" : " min-h-screen"}`}>
      {inPageBar && (
        <PageBarTitle
          title={initialTitle}
          onRename={canEdit ? renameFromCrumb : undefined}
          emoji={iconEmoji}
        />
      )}
      {inPanel ? <PageBarPortal slot="actions">{topBar}</PageBarPortal> : topBar}
      {docked && <PageBarMenuItems>{overflowRows}</PageBarMenuItems>}
      {tocDialog}
      {canvas}
      {inlineComments}
      {recordingDrawer}
      {versionHistory}
      {canManageAccess && (
        <ShareDialog
          page={{ id: pageId, title: initialTitle, workspaceType }}
          open={accessOpen}
          onClose={() => setAccessOpen(false)}
          onChanged={() => revalidator.revalidate()}
        />
      )}
      {canManageAccess && moveOpen && moveDestinations.status === "ready" && (
        <FolderPicker
          open
          heading={`Move “${initialTitle}”`}
          {...movePage.pickerProps}
          onClose={() => setMoveOpen(false)}
        />
      )}
      {canEdit && (
        <ImportTemplateDialog
          open={templateImportOpen}
          onClose={() => setTemplateImportOpen(false)}
          pageId={pageId}
          workspaceType={workspaceType}
          workspaceId={workspaceId}
          onImport={(blocks) =>
            insertImportedBlocks(stripBlockIds(blocks) as Parameters<typeof insertImportedBlocks>[0])
          }
        />
      )}
      {dockLayer}
    </div>
  );

  // Provider wraps the whole surface so PresenceBar (in the top bar) and the
  // editor share one presence room.
  return collabToken ? (
    <PresenceProvider
      pageId={`doc:${pageId}`}
      token={collabToken}
      userName={userName}
      userId={currentUserId}
      photoUrl={photoUrl}
      subtitle={subtitle}
    >
      {body}
    </PresenceProvider>
  ) : (
    body
  );
}

function TypographyToggle({
  label,
  checked,
  onToggle,
}: {
  label: string;
  checked: boolean;
  onToggle: () => void;
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      onClick={onToggle}
      className="flex w-full items-center justify-between rounded-md px-2 py-1.5 text-left text-foreground hover:bg-muted"
    >
      <span>{label}</span>
      <span
        className={`relative h-4 w-7 shrink-0 rounded-full transition-colors ${
          checked ? "bg-os-accent" : "bg-muted-foreground/30"
        }`}
      >
        <span
          className={`absolute left-0 top-0.5 h-3 w-3 rounded-full bg-white transition-transform ${
            checked ? "translate-x-3.5" : "translate-x-0.5"
          }`}
        />
      </span>
    </button>
  );
}
