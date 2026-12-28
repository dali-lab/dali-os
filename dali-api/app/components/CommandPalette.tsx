import { isComposing } from "~/components/ui/composing";
import { useEffect, useMemo, useRef, useState } from "react";
import { Z } from "~/components/ui/z";
import { submitLogout } from "~/lib/logout";
import { paletteMatches } from "~/components/command-palette-match";
import type { LucideIcon } from "lucide-react";
import {
  Search,
  ListTodo,
  Calendar,
  ClipboardList,
  Briefcase,
  FolderKanban,
  Folder,
  Users2,
  UsersRound,
  Handshake,
  GraduationCap,
  Settings,
  HelpCircle,
  Code2,
  UserCircle,
  FileText,
  FileQuestion,
  ClipboardCheck,
  Mail,
  FileSignature,
  Shapes,
  NotebookPen,
  Presentation,
  CalendarRange,
  PanelLeftClose,
  PanelLeftOpen,
  Compass,
  LogOut,
  CornerDownLeft,
  Loader2,
  Link as LinkIcon,
  AppWindow,
  SquareArrowOutUpRight,
  Download,
  Sparkles,
  Library,
  Receipt,
  Plus,
} from "lucide-react";
import { requestNewTask } from "~/projects/progress/new-task/events";
import { Modal } from "~/components/Modal";
import { Avatar } from "~/components/ui/Avatar";
import { createSearchCache, sameItems, type SearchCache } from "~/lib/search-cache";
import { highlightParts, shortAge } from "~/lib/search-display";
import { looksLikeQuestion } from "~/ask/thread";
import { setFocusPreference } from "~/lib/focus-mode";
import { renameItem } from "~/components/shell/PageBarTitleCrumb";
import { usePageBarTitle, usePageMenu } from "~/components/shell/page-bar-slot";
import { pageCommands, type PageMenuItems } from "~/components/shell/page-menu";
import { COPY_LINK_SHORTCUT } from "~/lib/shortcuts";
import type { SearchResult, SearchResultType } from "~/lib/search";
import { iconForCategory } from "~/lib/file-icon";
import { ADMIN_SECTIONS } from "~/admin/adminNav";
import { CORE_CLUSTERS } from "~/core/coreNav";
import type { NavCluster } from "~/lib/cluster-nav";
import { CE_CREDIT_NAV_ITEM, GROUPS_NAV_ITEM, HOME_NAV_ITEM, MENTORSHIP_WARNINGS_NAV_ITEM, pinnedNavItems, ROOMS_NAV_ITEM, visibleAreas, visibleSubtabs, type RoleFlags } from "~/lib/nav-areas";
import type { PortalNavItem } from "~/lib/portal-nav";
import type { FeatureFlagMap } from "~/lib/feature-flags";
import { TextInput } from "~/components/ui/TextInput";

export type CommandPaletteRoles = RoleFlags;

interface CommandPaletteProps {
  open: boolean;
  onClose: () => void;
  /** Whether the sidebar is hidden — drives the focus-mode command. */
  focusMode: boolean;
  /** Omitted only by the portal shell, where the viewer holds no lab role and
   *  the member sections are skipped wholesale. */
  roles?: CommandPaletteRoles;
  /** Feature flags to gate search sections and nav entries. */
  flags?: Partial<FeatureFlagMap>;
  /** The non-member shell's four rows. When given, "Go to" is exactly these —
   *  the member registry (areas, Core/Admin tools, workspace and tour commands)
   *  describes surfaces a student can't reach, so none of it is offered. */
  portalNav?: PortalNavItem[];
  searchEndpoint?: string;
  /** Adds Copy link to "On this page". */
  onCopyLink?: () => void;
  /** Set only in a desktop browser with the app available; adds the open and download commands. */
  onOpenInDesktop?: () => void;
  /** Open a result. `toSide` = ⌘/Ctrl+Enter (side panel, background desktop tab, or a new browser tab). */
  onOpen: (url: string, label: string, toSide: boolean) => void;
  /** Set when Ask DALI is on for the viewer; adds the Ask row carrying the typed text. */
  onAsk?: (question: string) => void;
}

type PaletteAction =
  | { kind: "navigate"; url: string; label: string }
  | { kind: "run"; run: () => void };

interface PaletteItem {
  id: string;
  title: string;
  keywords?: string[];
  subtitle?: string;
  /** Search results only: where the result lives, shown in place of the subtitle. */
  context?: string;
  changedAt?: string;
  snippet?: string;
  icon: LucideIcon;
  /** Present for entity results; drives the avatar-vs-icon leading slot. */
  type?: SearchResultType;
  photoUrl?: string | null;
  /** Custom emoji for entity results (project + page/document icons); shown
   *  instead of the type glyph when set. */
  iconEmoji?: string | null;
  destructive?: boolean;
  action: PaletteAction;
}

// Each result type maps to an icon and a display section. Multiple types can
// share a section (forms + folders, or the hiring-library artifacts) so the
// palette doesn't sprout one section per entity kind.
export const TYPE_META: Record<SearchResultType, { icon: LucideIcon; section: string }> = {
  person: { icon: UsersRound, section: "People" },
  group: { icon: Users2, section: "Groups" },
  project: { icon: FolderKanban, section: "Projects" },
  task: { icon: ListTodo, section: "Tasks" },
  education: { icon: GraduationCap, section: "Education" },
  partner: { icon: Handshake, section: "Partners" },
  partnerContact: { icon: UserCircle, section: "Partners" },
  document: { icon: FileText, section: "Documents" },
  application: { icon: Briefcase, section: "Applicants" },
  form: { icon: ClipboardList, section: "Forms" },
  challenge: { icon: FileQuestion, section: "Hiring library" },
  rubric: { icon: ClipboardCheck, section: "Hiring library" },
  confidentialityAgreement: { icon: FileSignature, section: "Hiring library" },
  cycle: { icon: CalendarRange, section: "Hiring cycles" },
  partnerApplication: { icon: Handshake, section: "Partner applications" },
  helpArticle: { icon: HelpCircle, section: "Help" },
  devDoc: { icon: Code2, section: "Developer docs" },
  resources: { icon: Library, section: "Resources" },
};

const PAGE_KIND_ICON = { Folder, Whiteboard: Shapes, Notebook: NotebookPen, Slides: Presentation } as const;

export function resultIcon(r: Pick<SearchResult, "type" | "pageKind" | "fileCategory">): LucideIcon {
  if (r.pageKind) return PAGE_KIND_ICON[r.pageKind];
  if (r.fileCategory) return iconForCategory(r.fileCategory);
  return TYPE_META[r.type].icon;
}

const SECTION_ORDER = [
  "People",
  "Projects",
  "Tasks",
  "Education",
  "Partners",
  "Documents",
  "Groups",
  "Applicants",
  "Forms",
  "Hiring library",
  "Hiring cycles",
  "Partner applications",
  "Resources",
  "Help",
  "Developer docs",
];

const NO_ROLES: CommandPaletteRoles = {
  isCore: false,
  isAdmin: false,
  isDomainLead: false,
  isInterviewer: false,
  canViewForms: false,
  canViewStaffing: false,
  hasHiringAccess: false,
  hasActiveHiringAccess: false,
  isLabMentor: false,
  isInstructor: false,
  hasAlumniView: false,
};

function fetchPaletteResults(endpoint: string) {
  return async (q: string): Promise<SearchResult[] | null> => {
    try {
      const r = await fetch(`${endpoint}?q=${encodeURIComponent(q)}`, { credentials: "include" });
      if (!r.ok) return null;
      return ((await r.json()) as { results?: SearchResult[] }).results ?? [];
    } catch {
      return null;
    }
  };
}

const searchCaches = new Map<string, SearchCache<SearchResult>>();

function searchCacheFor(endpoint: string): SearchCache<SearchResult> {
  let cache = searchCaches.get(endpoint);
  if (!cache) {
    cache = createSearchCache<SearchResult>({ fetch: fetchPaletteResults(endpoint), debounceMs: 150 });
    searchCaches.set(endpoint, cache);
  }
  return cache;
}

export const paletteSearchCache = searchCacheFor("/api/search");

export function CommandPalette({ open, onClose, focusMode, roles = NO_ROLES, flags = {}, portalNav, searchEndpoint = "/api/search", onOpen, onCopyLink, onOpenInDesktop, onAsk }: CommandPaletteProps) {
  const searchCache = searchCacheFor(searchEndpoint);
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<SearchResult[]>([]);
  // The query `results` belong to. Compared against the live query during
  // render, so a keystroke reads as "searching" in the frame it paints —
  // flipping a flag from an effect lands a frame late and flashes "No matches".
  const [resultsQuery, setResultsQuery] = useState("");
  const [selectedIndex, setSelectedIndex] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLDivElement>(null);

  // Fresh palette each open.
  useEffect(() => {
    if (open) {
      setQuery("");
      setResults([]);
      setResultsQuery("");
      setSelectedIndex(0);
    }
  }, [open]);

  // Debounced entity search. Queries seen this session show their last results
  // at once while a fresh request runs; a stale response never overwrites a
  // newer query because the effect that asked for it has been cleaned up.
  useEffect(() => {
    if (!open) return;
    const q = query.trim();
    if (q.length < 2) {
      setResults([]);
      setResultsQuery(q);
      return;
    }
    let live = true;
    const hit = searchCache.peek(q);
    const show = (items: SearchResult[]) => setResults((prev) => (sameItems(prev, items) ? prev : items));
    if (hit) {
      show(hit.items);
      setResultsQuery(q);
    }
    void searchCache.loadDebounced(q).then((items) => {
      if (!live) return;
      if (items) show(items);
      setResultsQuery(q);
    });
    return () => {
      live = false;
    };
  }, [open, query, searchCache]);

  // Document/form search results live under one unified "Drive" section, and the
  // "Documents" + "Forms" section-order entries collapse into a single "Drive".
  const effectiveMeta = useMemo((): typeof TYPE_META => {
    const patched = { ...TYPE_META };
    patched.document = { ...patched.document, section: "Drive" };
    patched.form = { ...patched.form, section: "Drive" };
    return patched;
  }, []);

  const effectiveSectionOrder = useMemo(
    () =>
      SECTION_ORDER.map((s) => (s === "Documents" || s === "Forms" ? "Drive" : s)).filter(
        (s, i, arr) => arr.indexOf(s) === i,
      ),
    [],
  );

  const pageMenu = usePageMenu();
  const pageTitle = usePageBarTitle();
  const onThisPage = useMemo((): PaletteItem[] => {
    const shellItems: PageMenuItems = [
      renameItem(pageTitle),
      onCopyLink && { group: "link", key: "copy-link", label: "Copy link", icon: LinkIcon, keywords: ["copy link to this page", "url", "share"], shortcut: COPY_LINK_SHORTCUT, onSelect: onCopyLink },
      onOpenInDesktop && { group: "link", key: "open-in-app", label: "Open in desktop app", icon: AppWindow, onSelect: onOpenInDesktop },
    ];
    const q = query.trim().toLowerCase();
    return pageCommands([...shellItems, ...pageMenu.items])
      .filter((c) => q !== "" || !c.nested)
      .map((c): PaletteItem => ({
        id: `page-${c.key}`,
        title: c.label,
        keywords: c.keywords,
        subtitle: c.shortcut,
        icon: c.icon ?? SquareArrowOutUpRight,
        destructive: c.destructive,
        // After the palette has closed, so a dialog the row opens keeps its focus.
        action: "to" in c ? { kind: "navigate", url: c.to, label: c.label } : { kind: "run", run: () => window.setTimeout(c.onSelect, 0) },
      }))
      .filter((item) => paletteMatches(item, q));
  }, [pageMenu.items, pageTitle, onCopyLink, onOpenInDesktop, query]);

  // Static "Go to" + "Commands" entries, built from role flags (no round-trip)
  // and filtered client-side by the current query.
  const staticSections = useMemo(() => {
    // "Go to" derives from the sidebar registry (NAV_AREAS) so the palette can't
    // drift from it: each visible area yields its hub plus every visible sub-tab.
    // Admin is the exception — its finer cluster entries live in the dedicated
    // "Admin" section below, so here we emit only its hub.
    if (portalNav) {
      const q = query.trim().toLowerCase();
      const match = (i: PaletteItem) => paletteMatches(i, q);
      return {
        nav: portalNav.map((i) => navItem(i.label, i.href, i.icon)).filter(match),
        core: [],
        admin: [],
        commands: [
          {
            id: "cmd-logout",
            title: "Log out",
            subtitle: "Command",
            icon: LogOut,
            action: { kind: "run" as const, run: submitLogout },
          },
        ].filter(match),
      };
    }

    const home = HOME_NAV_ITEM;
    const nav: PaletteItem[] = [
      navItem(home.label, home.href, home.icon),
      navItem("My tasks", "/notifications", ListTodo),
      ...(roles.hasAlumniView
        ? []
        : [navItem("Calendar", "/calendar", Calendar), navItem("Email", "/email", Mail)]),
      // The pinned tail (Drive) sits outside every area, so it reaches the
      // palette from the same registry the sidebar rail reads.
      ...[
        ...pinnedNavItems(roles),
        ROOMS_NAV_ITEM,
        ...(roles.hasAlumniView ? [] : [GROUPS_NAV_ITEM]),
        ...(roles.owesCeCredit ? [CE_CREDIT_NAV_ITEM] : []),
        ...(roles.isCore && flags["mentorship-warnings"] ? [MENTORSHIP_WARNINGS_NAV_ITEM] : []),
      ].map((i) => navItem(i.label, i.href, i.icon)),
      ...visibleAreas(roles, flags).flatMap((area) => {
        const hub = navItem(area.label, area.hubPath, area.icon);
        if (area.key === "admin") return [hub];
        const subs = visibleSubtabs(area, roles)
          .filter((t) => t.href !== area.hubPath)
          .map((t) => navItem(`${area.label} › ${t.label}`, t.href, t.icon));
        return [hub, ...subs];
      }),
      navItem("Profile", "/profile", UserCircle),
      navItem("Settings", "/settings", Settings),
      navItem("Help", "/help", HelpCircle),
    ];

    const commands: PaletteItem[] = [
      {
        id: "cmd-focus",
        title: focusMode ? "Show sidebar" : "Hide sidebar (focus mode)",
        subtitle: "Command",
        icon: focusMode ? PanelLeftOpen : PanelLeftClose,
        action: {
          kind: "run",
          run: () => {
            setFocusPreference(!focusMode);
            window.location.reload();
          },
        },
      },
      {
        id: "cmd-tour",
        title: "Start the tour",
        subtitle: "Command",
        icon: Compass,
        action: { kind: "run", run: () => window.dispatchEvent(new Event("dali:start-tour")) },
      },
      ...(!roles.hasAlumniView
        ? [
            {
              id: "cmd-new-task",
              title: "New task",
              keywords: ["create", "add", "todo"],
              subtitle: "Command",
              icon: Plus,
              action: { kind: "run", run: () => window.setTimeout(requestNewTask, 0) },
            } satisfies PaletteItem,
            {
              id: "cmd-add-receipt",
              title: "New expense",
              keywords: ["receipt", "reimburse"],
              subtitle: "Command",
              icon: Receipt,
              action: { kind: "navigate", url: "/expenses", label: "Expenses" },
            } satisfies PaletteItem,
            {
              id: "cmd-refer-partner",
              title: "Refer a partner",
              keywords: ["referral", "lead"],
              subtitle: "Command",
              icon: Handshake,
              action: { kind: "navigate", url: "/refer", label: "Refer a partner" },
            } satisfies PaletteItem,
          ]
        : []),
      ...(onOpenInDesktop
        ? [
            {
              id: "cmd-download-desktop",
              title: "Download the desktop app",
              subtitle: "Command",
              icon: Download,
              action: { kind: "navigate", url: "/download", label: "Download" },
            } satisfies PaletteItem,
          ]
        : []),
      {
        id: "cmd-logout",
        title: "Log out",
        subtitle: "Command",
        icon: LogOut,
        action: { kind: "run", run: submitLogout },
      },
    ];

    // Admin + Core tools, generated from the same cluster registries their hubs
    // and pill rows use. Gated exactly like the pages: any Core member sees
    // every cluster except Finance, which is Admin-only. The "documents" cluster
    // is hidden from the palette (agreements are authored in the Drive). Admin is
    // strictly system-level (ADMIN_SECTIONS) and Core owns the process tools
    // (CORE_CLUSTERS), so the two lists never overlap.
    const sectionItems = (prefix: string, clusters: readonly NavCluster[]) =>
      clusters
        .filter((c) => (roles.isAdmin || !c.adminOnly) && c.key !== "documents")
        .flatMap((c) =>
          c.sections.filter((s) => roles.isAdmin || !s.adminOnly).map((s) => ({
            id: `${prefix}-${s.key}`,
            title: s.label,
            subtitle: c.label,
            icon: s.icon,
            action: { kind: "navigate", url: s.to, label: s.label } as const,
          })),
        );

    const admin: PaletteItem[] = roles.isCore
      ? sectionItems("admin", ADMIN_SECTIONS)
      : [];
    const core: PaletteItem[] = roles.isCore
      ? sectionItems("core", CORE_CLUSTERS)
      : [];

    const q = query.trim().toLowerCase();
    const match = (i: PaletteItem) => paletteMatches(i, q);
    return {
      nav: nav.filter(match),
      core: core.filter(match),
      admin: admin.filter(match),
      commands: commands.filter(match),
    };
  }, [roles, flags, portalNav, focusMode, query, onOpenInDesktop]);

  const sections = useMemo(() => {
    const out: { key: string; label: string; items: PaletteItem[] }[] = [];
    const here = { key: "page", label: "On this page", items: onThisPage };
    const searching = query.trim() !== "";
    if (here.items.length && !searching) out.push(here);
    if (staticSections.nav.length) out.push({ key: "nav", label: "Go to", items: staticSections.nav });
    if (staticSections.core.length)
      out.push({ key: "core", label: "Core", items: staticSections.core });
    if (staticSections.admin.length)
      out.push({ key: "admin", label: "Admin", items: staticSections.admin });
    if (here.items.length && searching) out.push(here);
    if (staticSections.commands.length)
      out.push({ key: "cmd", label: "Commands", items: staticSections.commands });
    for (const section of effectiveSectionOrder) {
      const items = results
        .filter((r) => effectiveMeta[r.type].section === section)
        .map((r) => resultItem(r));
      if (items.length) out.push({ key: section, label: section, items });
    }
    const question = query.trim();
    if (onAsk && question.length >= 2) {
      const ask = {
        key: "ask",
        label: "Ask",
        items: [
          {
            id: "ask-dali",
            title: "Ask DALI",
            subtitle: "Get an answer from DALI docs, meetings and tasks",
            icon: Sparkles,
            action: { kind: "run", run: () => onAsk(question) } as const,
          },
        ],
      };
      if (looksLikeQuestion(question)) out.unshift(ask);
      else out.push(ask);
    }
    return out;
  }, [onThisPage, staticSections, results, effectiveMeta, effectiveSectionOrder, query, onAsk]);

  const flatItems = useMemo(() => sections.flatMap((s) => s.items), [sections]);

  // Reset highlight to the top item as the visible set changes.
  useEffect(() => {
    setSelectedIndex(0);
  }, [query, results]);

  // Keep the highlighted row in view during arrow navigation.
  useEffect(() => {
    listRef.current
      ?.querySelector(`[data-idx="${selectedIndex}"]`)
      ?.scrollIntoView({ block: "nearest" });
  }, [selectedIndex]);

  function select(item: PaletteItem, toSide: boolean) {
    if (item.action.kind === "navigate") onOpen(item.action.url, item.action.label, toSide);
    else item.action.run();
    onClose();
  }

  function onKeyDown(e: React.KeyboardEvent) {
    if (isComposing(e)) return;
    if (e.key === "ArrowDown") {
      e.preventDefault();
      // Wrap around: past the last item jumps back to the first, and vice versa.
      if (flatItems.length) setSelectedIndex((i) => (i + 1) % flatItems.length);
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      if (flatItems.length) setSelectedIndex((i) => (i - 1 + flatItems.length) % flatItems.length);
    } else if (e.key === "Enter") {
      e.preventDefault();
      const item = flatItems[selectedIndex];
      if (item) select(item, e.metaKey || e.ctrlKey);
    }
  }

  let runningIdx = -1;
  const trimmedQuery = query.trim();
  const isSearching = trimmedQuery.length >= 2 && resultsQuery !== trimmedQuery;

  return (
    <Modal
      open={open}
      onClose={onClose}
      isDirty={false}
      labelledBy="command-palette-title"
      initialFocusRef={inputRef}
      className={`fixed inset-0 ${Z.modal} flex items-start justify-center bg-os-overlay pb-4 pt-[12vh] max-md:pt-[12dvh] px-[max(1rem,env(safe-area-inset-left))] overflow-y-auto`}
      containerClassName="rounded-os-card border border-border bg-popover shadow-[0_24px_64px_var(--color-os-shadow)] max-w-xl w-full overflow-hidden"
    >
      <h2 id="command-palette-title" className="sr-only">
        Search and commands
      </h2>

      <div className="flex items-center gap-2.5 border-b border-border px-4 py-3.5 text-sm text-foreground">
        <Search className="size-icon text-muted-foreground shrink-0" aria-hidden />
        <TextInput
          ref={inputRef}
          variant="bare"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          onKeyDown={onKeyDown}
          placeholder="Search people, projects, docs… or run a command"
          className="flex-1"
          aria-label="Search and commands"
          autoComplete="off"
          spellCheck={false}
        />
      </div>

      <div ref={listRef} className="max-h-[60vh] overflow-y-auto py-2 max-md:max-h-[50dvh]">
        {flatItems.length === 0 ? (
          isSearching ? (
            <div
              className="flex flex-col items-center justify-center gap-2 px-4 py-10 text-sm text-muted-foreground"
              role="status"
              aria-live="polite"
            >
              <Loader2
               className="size-icon-lg animate-spin motion-reduce:animate-none text-os-accent-ink"
                aria-hidden
              />
              Searching…
            </div>
          ) : (
            <p className="px-4 py-6 text-center text-sm text-muted-foreground">
              {trimmedQuery.length >= 2 ? "No matches" : "Type to search"}
            </p>
          )
        ) : (
          <>
            {sections.map((section) => (
            <div key={section.key} className="mb-1 last:mb-0">
              <p className="px-4 pt-2 pb-1 text-xs font-semibold text-muted-foreground">
                {section.label}
              </p>
              {section.items.map((item) => {
                runningIdx += 1;
                const idx = runningIdx;
                const active = idx === selectedIndex;
                const Icon = item.icon;
                const isPerson = item.type === "person";
                return (
                  <button
                    key={item.id}
                    type="button"
                    data-idx={idx}
                    // onMouseDown (not onClick) so the input doesn't blur first,
                    // and onMouseMove to sync the highlight to the pointer.
                    onMouseMove={() => setSelectedIndex(idx)}
                    onClick={(e) => select(item, e.metaKey || e.ctrlKey)}
                    className={`block w-full px-4 py-2 text-left text-sm transition-colors ${
                      active ? "bg-os-accent-ink/15" : "hover:bg-muted/50"
                    } ${item.destructive ? "text-destructive" : active ? "text-foreground" : "text-foreground/80"
                    }`}
                  >
                    <span className="flex items-center gap-3">
                    {isPerson ? (
                      <Avatar photoUrl={item.photoUrl} name={item.title} size="xs" className="shrink-0" />
                    ) : item.iconEmoji ? (
                      <span
                        className="w-4 h-4 shrink-0 flex items-center justify-center text-sm leading-none"
                        aria-hidden
                      >
                        {item.iconEmoji}
                      </span>
                    ) : (
                      <Icon
                        className={`size-icon shrink-0 ${active ? "text-os-accent-ink" : "text-muted-foreground"}`}
                        aria-hidden
                      />
                    )}
                    <span className="min-w-0 flex-1 truncate">
                      {item.type ? <Highlighted text={item.title} query={trimmedQuery} /> : item.title}
                    </span>
                    {(item.context ?? item.subtitle) && (
                      <span className="min-w-0 max-w-[45%] shrink-[4] truncate text-xs text-muted-foreground">
                        {item.context ?? item.subtitle}
                      </span>
                    )}
                    <span className="w-6 shrink-0 text-right text-xs tabular-nums text-muted-foreground">
                      {shortAge(item.changedAt)}
                    </span>
                    <CornerDownLeft
                      className={`size-icon-sm shrink-0 text-muted-foreground ${active ? "" : "invisible"}`}
                      aria-hidden
                    />
                    </span>
                    {item.snippet && (
                      <span className="mt-0.5 block truncate pl-7 text-xs text-muted-foreground">
                        <Highlighted text={item.snippet} query={trimmedQuery} />
                      </span>
                    )}
                  </button>
                );
              })}
            </div>
            ))}
            {isSearching && (
              <div
                className="flex items-center gap-2 px-4 py-3 text-sm text-muted-foreground border-t border-border"
                role="status"
                aria-live="polite"
              >
                <Loader2
                 className="size-icon animate-spin motion-reduce:animate-none"
                  aria-hidden
                />
                Searching…
              </div>
            )}
          </>
        )}
      </div>
    </Modal>
  );
}

function Highlighted({ text, query }: { text: string; query: string }) {
  return (
    <>
      {highlightParts(text, query).map((part, i) =>
        part.match ? (
          <span key={i} className="font-semibold text-foreground">
            {part.text}
          </span>
        ) : (
          part.text
        ),
      )}
    </>
  );
}

function navItem(title: string, url: string, icon: LucideIcon): PaletteItem {
  return { id: `nav-${url}`, title, subtitle: "Go to", icon, action: { kind: "navigate", url, label: title } };
}

function resultItem(r: SearchResult): PaletteItem {
  return {
    id: `${r.type}-${r.id}`,
    title: r.title,
    subtitle: r.subtitle,
    context: r.context,
    changedAt: r.changedAt,
    snippet: r.snippet,
    icon: resultIcon(r),
    type: r.type,
    photoUrl: r.photoUrl,
    iconEmoji: r.iconEmoji,
    action: { kind: "navigate", url: r.url, label: r.title },
  };
}
