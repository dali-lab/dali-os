import { SaveStatus } from "~/components/ui/SaveStatus";
import { buttonClasses } from "~/components/ui/Button";
import { isComposing } from "~/components/ui/composing";
import { savePageMeta as postPageMeta, savePageStyle } from "~/components/doc/save-page-meta";
import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type KeyboardEvent,
  type ReactNode,
  type RefObject,
} from "react";
import { useNavigate, useRevalidator } from "react-router";
import { BookOpen, Download, FileDown, History, LayoutTemplate, Link, List, MessageSquare, MoreHorizontal, Printer, Replace, Search, Type, Upload } from "lucide-react";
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
import { PageMenuRows } from "~/components/shell/OverflowMenu";
import type { PageMenuItems } from "~/components/shell/page-menu";
import { PageBarShareButton } from "~/components/shell/PageBarShareButton";
import { PageBarMenuItems, PageBarPortal, SHELL_HEADER_VAR, pageBarTextButton, usePageBarSlot } from "~/components/shell/page-bar-slot";
import { useTaskProjects } from "~/components/doc/task/task-api";
import { taskBlockConfig } from "~/components/doc/task/task-composer-state";
import { PageIconPicker } from "./doc-chrome/PageIconPicker";
import { PageCover } from "./doc-chrome/PageCover";
import { DocToc } from "./doc-chrome/DocToc";
import { relativeTime } from "~/lib/relative-time";
import { Menu, Tooltip } from "~/components/ui/floating";
import { useOsChrome } from "~/components/os-chrome";
import { cn } from "~/lib/cn";
import { Z } from "~/components/ui/z";
import { ShareDialog } from "~/components/sharing/ShareDialog";
import { useItemMenu } from "~/components/drive/ItemMenu";
import { EditorBar } from "~/components/shell/EditorBar";
import { useToast } from "~/components/ui/toast";
import { MARKDOWN_IMPORT_ACCEPT, importMarkdownFile } from "~/lib/markdown-import-client";
import { createNotebookRequest, notebookRequest, sendJson } from "~/components/notebooks/notebook-requests";
import { ImportTemplateDialog } from "./doc-chrome/ImportTemplateDialog";
import { labMeetingNoteDefaultOptions, type MeetingNoteType } from "./doc-chrome/template-menu";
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

const REVEAL_ON_HOVER =
  "opacity-0 transition-opacity group-hover/header:opacity-100 group-focus-within/meta:opacity-100 group-has-[[aria-expanded=true],[aria-busy=true]]/meta:opacity-100 touch:opacity-100";

const DOWNLOAD_FORMATS = [
  { format: "pdf", label: "PDF" },
  { format: "docx", label: "Word" },
  { format: "md", label: "Markdown" },
] as const;

const FONTS = [
  { key: "default", label: "Default font" },
  { key: "serif", label: "Serif font" },
  { key: "mono", label: "Mono font" },
] as const;

const TYPOGRAPHY_SWITCHES = [
  { key: "smallText", label: "Small text" },
  { key: "fullWidth", label: "Full width" },
  { key: "nestingGuides", label: "Nesting guides" },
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
  const [accessOpen, setAccessOpen] = useState(false);
  const [tocOpen, setTocOpen] = useState(false);
  const toast = useToast();
  const docProjectId = workspaceType === "Project" ? workspaceId : null;
  const taskProjects = useTaskProjects(canEdit);
  const docOfferingId = workspaceType === "EducationOffering" ? workspaceId : null;
  const taskBlock = useMemo(
    () => taskBlockConfig(taskProjects, docProjectId, docOfferingId),
    [taskProjects, docProjectId, docOfferingId],
  );
  const item = useItemMenu({
    item: { id: pageId, title: initialTitle, type: "doc", workspaceType, workspaceId },
    noun: "document",
    canManage: canManageAccess,
    copyKind: "FreeForm",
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
  const savedTypoRef = useRef(typo);

  async function saveTypography(next: PageTypography) {
    setTypo(next);
    if (await savePageStyle(pageId, next, toast)) savedTypoRef.current = next;
    else setTypo((now) => (now === next ? savedTypoRef.current : now));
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
    const before = { iconEmoji, coverImageUrl };
    if (patch.iconEmoji !== undefined) setIconEmoji(patch.iconEmoji);
    if (patch.coverImageUrl !== undefined) setCoverImageUrl(patch.coverImageUrl);
    if (await postPageMeta(pageId, patch, toast)) {
      revalidator.revalidate();
      return;
    }
    if (patch.iconEmoji !== undefined) setIconEmoji((now) => (now === patch.iconEmoji ? before.iconEmoji : now));
    if (patch.coverImageUrl !== undefined) setCoverImageUrl((now) => (now === patch.coverImageUrl ? before.coverImageUrl : now));
  }

  async function convertToNotebook() {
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

  async function saveTemplateSetting(body: unknown, undo: () => void) {
    const saved = await sendJson({ url: `/api/pages/${pageId}/template`, body });
    if (saved.ok) {
      revalidator.revalidate();
      return;
    }
    undo();
    toast.error("Couldn't change the template setting. Try again.");
  }

  async function toggleTemplate() {
    const next = !templateMarked;
    setTemplateMarked(next);
    await saveTemplateSetting({ intent: "setTemplate", isTemplate: next }, () => setTemplateMarked(!next));
  }

  async function toggleProjectMeetingNoteTemplate() {
    const next = !projectMeetingNoteActive;
    setProjectMeetingNoteActive(next);
    await saveTemplateSetting({ intent: "setProjectMeetingNoteTemplate", active: next }, () => setProjectMeetingNoteActive(!next));
  }

  async function applyLabMeetingNoteDefault(next: MeetingNoteType | null) {
    const meetingType = next ?? labMeetingNoteDefault;
    if (!meetingType) return;
    setLabMeetingNoteDefaultState(next);
    await saveTemplateSetting({ intent: "setLabMeetingNoteDefault", meetingType, active: next !== null }, () =>
      setLabMeetingNoteDefaultState(labMeetingNoteDefault),
    );
  }

  // Debounced title save — fires at most once per 800ms burst.
  const titleTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const savedTitleRef = useRef(initialTitle.trim());
  const sentTitleRef = useRef(initialTitle.trim());

  // FIX 5: read textContent from the DOM directly (not React state) to avoid
  // feeding state back into the controlled h1 which resets the caret to 0.
  function scheduleTitleSave(text: string) {
    pendingTitleRef.current = text;
    setLocallyEdited(true);
    if (titleTimer.current) clearTimeout(titleTimer.current);
    titleTimer.current = setTimeout(() => flushTitle(), 800);
  }

  function flushTitle(leaving = false) {
    if (titleTimer.current) clearTimeout(titleTimer.current);
    titleTimer.current = null;
    const trimmed = pendingTitleRef.current.trim();
    if (trimmed && trimmed !== sentTitleRef.current) void persistTitle(trimmed, leaving);
  }

  async function persistTitle(trimmed: string, leaving = false) {
    sentTitleRef.current = trimmed;
    if (!leaving) setSavingTitle(true);
    const saved = await postPageMeta(pageId, { title: trimmed }, toast, { keepalive: leaving });
    if (!leaving) setSavingTitle(false);
    if (saved) {
      savedTitleRef.current = trimmed;
      revalidator.revalidate();
      window.parent.postMessage(
        { type: "dali:documentTitleChanged", pageId, title: trimmed },
        window.location.origin,
      );
      return;
    }
    if (sentTitleRef.current !== trimmed) return;
    sentTitleRef.current = savedTitleRef.current;
    if (titleFocusedRef.current || pendingTitleRef.current.trim() !== trimmed) return;
    pendingTitleRef.current = savedTitleRef.current;
    if (titleRef.current) titleRef.current.textContent = savedTitleRef.current;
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
    }
    pendingTitleRef.current = initialTitle;
    savedTitleRef.current = initialTitle.trim();
    sentTitleRef.current = initialTitle.trim();
    const leave = () => flushTitle(true);
    window.addEventListener("pagehide", leave);
    return () => {
      window.removeEventListener("pagehide", leave);
      leave();
    };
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
  const titleRef = useRef<HTMLSpanElement | null>(null);

  // "Enter" in the title moves focus into the first editor block.
  function onTitleKeyDown(e: KeyboardEvent<HTMLHeadingElement>) {
    if (isComposing(e)) return;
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
  const download = (format: string) => window.location.assign(`/documents/${pageId}/export?format=${format}`);
  const turnInto = [
    ...(notebookConversion ? [{ key: "notebook", label: "Notebook", icon: BookOpen, onSelect: () => void convertToNotebook() }] : []),
    ...(canEdit && !templateMarked
      ? [{ key: "template", label: workspaceType === "Member" ? "Private template" : "Template", icon: LayoutTemplate, onSelect: () => void toggleTemplate() }]
      : []),
  ];
  const menuItems: PageMenuItems = [
    inPanel && hasComments && { group: "overflow", key: "comments", label: commentsOpen ? "Hide comments" : "Show comments", icon: MessageSquare, onSelect: () => setCommentsOpen((o) => !o) },
    ...item.rows,
    docked && headings.length > 0 && { group: "contents", key: "contents", label: "Contents", icon: List, keywords: ["outline", "headings"], onSelect: () => setTocOpen(true) },
    {
      group: "contents",
      key: "find",
      label: "Find and replace",
      icon: Search,
      shortcut: docked ? FIND_SHORTCUT : undefined,
      onSelect: () => {
        setFindInitialQuery("");
        setFindOpen(true);
      },
    },
    canEdit && {
      group: "contents",
      key: "page-style",
      label: "Page style",
      icon: Type,
      keywords: ["font"],
      rows: [
        ...FONTS.map((f) => ({
          key: `font-${f.key}`,
          label: f.label,
          keywords: ["font"],
          checked: typo.font === f.key,
          keepOpen: true,
          onSelect: () => void saveTypography({ ...typo, font: f.key }),
        })),
        ...TYPOGRAPHY_SWITCHES.map((t) => ({
          key: t.key,
          label: t.label,
          checked: typo[t.key],
          keepOpen: true,
          onSelect: () => void saveTypography({ ...typo, [t.key]: !typo[t.key] }),
        })),
      ],
    },
    turnInto.length > 0 && { group: "contents", key: "turn-into", label: "Turn into", icon: Replace, rows: turnInto },
    canEdit && templateMarked && { group: "contents", key: "unmark-template", label: "Unmark as template", icon: LayoutTemplate, onSelect: () => void toggleTemplate() },
    templateMarked && meetingNoteTemplateAction?.scope === "project" && {
      group: "contents",
      key: "project-template",
      label: `Use for ${meetingNoteTemplateAction.projectName}'s meeting notes`,
      icon: LayoutTemplate,
      checked: projectMeetingNoteActive,
      onSelect: () => void toggleProjectMeetingNoteTemplate(),
    },
    templateMarked && meetingNoteTemplateAction?.scope === "lab" && {
      group: "contents",
      key: "lab-default",
      label: "Lab default for meeting notes",
      icon: LayoutTemplate,
      rows: labMeetingNoteDefaultOptions(meetingNoteTemplateAction.current).map(({ value, label }) => ({
        key: `lab-default-${value}`,
        label,
        checked: (labMeetingNoteDefault ?? "none") === value,
        onSelect: () => void applyLabMeetingNoteDefault(value === "none" ? null : value),
      })),
    },
    collabToken && { group: "contents", key: "history", label: "Version history", icon: History, shortcut: docked ? VERSION_HISTORY_SHORTCUT : undefined, onSelect: () => setHistoryOpen(true) },
    canEdit && {
      group: "contents",
      key: "import",
      label: "Import",
      icon: Upload,
      rows: [
        {
          key: "import-md",
          label: importingMarkdown ? "Importing…" : "Markdown",
          icon: Upload,
          disabled: importingMarkdown,
          onSelect: () => mdImportInputRef.current?.click(),
        },
        { key: "import-template", label: "Template", icon: LayoutTemplate, onSelect: () => setTemplateImportOpen(true) },
      ],
    },
    {
      group: "contents",
      key: "download",
      label: "Download",
      icon: Download,
      rows: [
        ...DOWNLOAD_FORMATS.map((f) => ({ key: `download-${f.format}`, label: f.label, icon: FileDown, onSelect: () => download(f.format) })),
        { key: "print", label: "Print or save as PDF", icon: Printer, onSelect: () => window.print() },
      ],
    },
  ];
  const menuFacts = [
    `${wordCount.toLocaleString("en-US")} ${wordCount === 1 ? "word" : "words"}`,
    ...(editedLabel ? [editedLabel] : []),
  ];

  const statusNodes = syncState ? (
    <span data-testid="doc-sync-status" className="inline-flex shrink-0">
      <SaveStatus
        state={savingTitle ? "saving" : syncState}
        savedNote={editedLabel}
        title={syncState === "offline" ? "Changes are saved on this device and will sync when you reconnect." : undefined}
      />
    </span>
  ) : (
    editedLabel && <span className="shrink-0 max-sm:hidden">{editedLabel}</span>
  );

  const shareButton = canManageAccess && <PageBarShareButton onClick={() => setAccessOpen(true)} />;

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
      <PageBarPortal slot="presence">
        <PresenceBar />
      </PageBarPortal>
      <EditorBar save={savingTitle ? "saving" : (syncState ?? undefined)} savedNote={editedLabel}>
        <div ref={topBarRef} className="flex items-center gap-1 text-sm text-os-muted">
          {commentsToggle}
          {topBarActions}
          {shareButton}
        </div>
      </EditorBar>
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
        tall
        ariaLabel={`Actions for ${initialTitle || "Untitled"}`}
        trigger={
          <button type="button" aria-label={`Actions for ${initialTitle || "Untitled"}`} className={headerBtn()}>
            <MoreHorizontal className={actionIcon} />
          </button>
        }
      >
        <PageMenuRows items={menuItems} facts={menuFacts} />
      </Menu>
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
        <div
          className={
            inPanel ? "px-1 pt-6 pb-6" : flat ? "w-full px-0 pt-2 pb-6" : cn("px-4 pb-6 pt-12 sm:px-7", !typo.fullWidth && "mx-auto max-w-[calc(var(--container-reading)+2*(54px+1.75rem))]")
          }
        >
          {/* The title block's left padding matches the .bn-editor
              drag-handle gutter (54px in BlockNote's core CSS, 28px in the
              side panel) so title and body text share a left edge. */}
          <div className={cn("group/header relative mb-1 pl-3", inPanel ? "sm:pl-[28px]" : "sm:pl-[54px]")}>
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
                <h1 className={cn(pageTitle, "doc-title min-w-0 leading-tight")}>
                <span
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
                    pendingTitleRef.current = (e.currentTarget.textContent ?? "").replace(/\n/g, "");
                    flushTitle();
                  }}
                  onInput={(e) => scheduleTitleSave((e.currentTarget.textContent ?? "").replace(/\n/g, ""))}
                  onKeyDown={onTitleKeyDown}
                  className="doc-title-editable block min-w-0 outline-none empty:before:content-[attr(data-placeholder)] empty:before:text-os-muted"
                />
                </h1>
              ) : (
                <h1 className={cn(pageTitle, "doc-title min-w-0 leading-tight select-text")}>
                  {initialTitle}
                </h1>
              )}
            </div>

            <div data-doc-meta className="group/meta mt-3 empty:hidden flex flex-wrap items-center gap-1">
              <TagPicker
                addClassName={REVEAL_ON_HOVER}
                targetType="doc"
                targetId={pageId}
                applied={tags}
                allTags={allTags}
                canEdit={canManageDocTags(isCore, workspaceType)}
                canCreate={canManageDocTags(isCore, workspaceType)}
                onChange={() => revalidator.revalidate()}
              />
              {canEdit && (!iconEmoji || !coverImageUrl) && (
                <span className={cn("flex items-center gap-1", REVEAL_ON_HOVER)}>
                  {!iconEmoji && (
                    <PageIconPicker iconEmoji={null} canEdit onChange={(e) => savePageMeta({ iconEmoji: e })} />
                  )}
                  {!coverImageUrl && (
                    <PageCover coverImageUrl={null} canEdit onChange={(url) => savePageMeta({ coverImageUrl: url })} />
                  )}
                </span>
              )}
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
                  <Link className="size-icon-sm shrink-0" />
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
            {findOpen && liveEditorRef.current && (
              <div className="dali-find-dock">
                <FindReplaceBar
                  editor={liveEditorRef.current}
                  canEdit={canEdit}
                  onClose={() => setFindOpen(false)}
                  initialQuery={findInitialQuery}
                />
              </div>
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
              <p className="mt-12 text-center text-sm text-os-muted italic select-none">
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
    <Drawer open={rail.open} isDirty={false} onClose={rail.onClose} labelledBy={RECORDING_RAIL_TITLE_ID} width={360}>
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
    <div
      ref={docSurfaceRef}
      className={`doc-surface flex flex-col${inPanel ? " doc-surface--panel" : ""}${flat ? "" : " min-h-screen"}`}
      style={{ "--doc-bar-h": stickyTop } as CSSProperties}
    >
      {inPageBar && (
        <PageBarTitle
          title={initialTitle}
          onRename={canEdit ? renameFromCrumb : undefined}
          emoji={iconEmoji}
        />
      )}
      {inPanel ? <PageBarPortal slot="actions">{topBar}</PageBarPortal> : topBar}
      {docked && <PageBarMenuItems items={menuItems} facts={menuFacts} />}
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
      {item.picker}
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
