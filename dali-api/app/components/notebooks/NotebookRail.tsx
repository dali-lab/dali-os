import { quoted } from "~/lib/confirm-copy";
import { Fragment, useEffect, useId, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Link, useNavigate, useRevalidator } from "react-router";
import { EllipsisVertical, FilePlus, FileText, List, MoreHorizontal, PanelLeftClose, Plus } from "lucide-react";
import { Modal, ModalHeader } from "~/components/Modal";
import { modalCardClass, useOsChrome } from "~/components/os-chrome";
import { buttonClasses } from "~/components/ui/Button";
import { IconButton, iconButtonClass } from "~/components/ui/IconButton";
import { useDialog } from "~/components/ui/dialog";
import { Combobox, InfoTip, Menu, Select, Tooltip } from "~/components/ui/floating";
import { useToast } from "~/components/ui/toast";
import { Truncated } from "~/components/ui/Truncated";
import { NotebookPicker } from "~/components/notebooks/NotebookPicker";
import {
  AUDIENCE_CHANGE_TITLE,
  audienceChangeBody,
  audienceChanges,
  type NotebookWho,
} from "~/components/notebooks/notebook-picker";
import { useNoteTemplates } from "~/components/notebooks/use-note-templates";
import { useNotebookRailState, type NotebookRailState } from "~/components/notebooks/use-rail-collapsed";
import {
  detachRequest,
  notebookRequest,
  removeFromNotebookRequest,
  renameRequest,
  sendJson,
  setNoteDateRequest,
  type JsonRequest,
} from "~/components/notebooks/notebook-requests";
import { DateField } from "~/components/ui/DateField";
import { useOpenMeetingNote } from "~/calendar/components/AddMeetingNoteModal";
import { useSeriesNotebook } from "~/calendar/lib/useSeriesNotebook";
import { restrictedLine, ruleLine, seriesOfferOf, type NoteMeetingInfo } from "~/components/notebooks/note-meeting-info";
import { NoteFaces } from "~/calendar/components/NoteFaces";
import { cn } from "~/lib/cn";
import { formatDateShort } from "~/lib/display";
import { TextInput } from "~/components/ui/TextInput";

export type NotebookTab = {
  id: string;
  label: string;
  meeting: string | null;
  isNote: boolean;
  week: string | null;
  /** YYYY-MM-DD in the application timezone, or null when the note has no date. */
  date: string | null;
};

export type NotebookView = {
  id: string;
  title: string;
  canEdit: boolean;
  canManage: boolean;
  workspaceType: string;
  workspaceId: string | null;
  /** Who can open the notebook, for the warning before a note moves to another audience. */
  who?: NotebookWho;
  /** The folder the notebook sits in; null at the top of its workspace. */
  folderId: string | null;
  templateId: string | null;
  projectId: string | null;
  /** The next meeting occurrence without a note, for the series that files here. */
  nextNotes: Array<{ meetingId: string; meetingTitle: string; occurrenceStart: string }>;
  tabs: NotebookTab[];
  /** Simple filing: who can open the notebook and where the meeting's new pages go. */
  meetingInfo?: NoteMeetingInfo | null;
};

/** Runs a notebook request, then toasts any failure or hands back to `onDone`. */
function useNotebookRequest() {
  const toast = useToast();
  return async (req: JsonRequest, onDone?: (data: Record<string, unknown> | undefined) => void) => {
    const res = await sendJson(req);
    if (!res.ok) {
      toast.error(res.error ?? "Something went wrong");
      return false;
    }
    onDone?.(res.data);
    return true;
  };
}

type Panel = "add-document" | "merge" | "template" | null;

/** The Add and ⋯ menus plus the dialogs they open; shared by the tab rail and
 *  the single-note line. `iconOnly` draws Add as a bare plus, the rail's header style.
 *  `show` renders just one of the two menus — the rail keeps ⋯ beside the title
 *  and draws Add as its own row (`addRow`) at the foot of the tab list. */
function NotebookControls({
  notebook,
  iconOnly = false,
  show = "all",
  addRow = false,
}: {
  notebook: NotebookView;
  iconOnly?: boolean;
  show?: "all" | "add" | "options";
  addRow?: boolean;
}) {
  const dialog = useDialog();
  const toast = useToast();
  const navigate = useNavigate();
  const revalidator = useRevalidator();
  const run = useNotebookRequest();
  const [panel, setPanel] = useState<Panel>(null);
  const nextNote = useOpenMeetingNote({ actionPath: "/calendar" });
  useEffect(() => {
    if (nextNote.error) toast.error(nextNote.error);
  }, [nextNote.error, toast]);

  if (!notebook.canEdit) return null;

  async function dissolve() {
    const ok = await dialog.confirm({
      title: `Dissolve ${quoted(notebook.title, "this notebook")}?`,
      description: "Each note becomes a plain document in the folder the notebook is in, and the notebook goes away.",
      confirmLabel: "Dissolve",
      tone: "destructive",
    });
    if (ok) await run(notebookRequest(notebook.id, { intent: "dissolve" }), () => revalidator.revalidate());
  }

  async function trash() {
    const ok = await dialog.confirm({
      title: `Move ${quoted(notebook.title, "this notebook")} to Trash?`,
      description: "The notebook and all of its notes go to Trash.",
      confirmLabel: "Move to trash",
      tone: "destructive",
    });
    if (ok) {
      await run(notebookRequest(notebook.id, { intent: "trash" }), () => {
        toast.success("Notebook moved to Trash");
        navigate("/drive");
      });
    }
  }

  return (
    <>
      <div className={cn("flex items-center gap-1", addRow && "w-full")}>
        {show !== "options" && (
        <Menu
          ariaLabel="Add to notebook"
          trigger={
            addRow ? (
              <button
                type="button"
                className="flex w-full items-center gap-2 rounded-os-item px-3 py-2 text-sm text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
              >
                <Plus className="size-icon" aria-hidden /> Add
              </button>
            ) : iconOnly ? (
              <Tooltip content="Add">
                <button type="button" className={iconButtonClass("md")}>
                  <Plus className="size-icon" aria-hidden />
                  <span className="sr-only">Add</span>
                </button>
              </Tooltip>
            ) : (
              <button type="button" className={buttonClasses("secondary", "sm")}>
                <Plus className="size-icon-sm" aria-hidden /> Add
              </button>
            )
          }
        >
          <Menu.Item
            icon={<FilePlus className="size-icon-sm" />}
            onSelect={() =>
              void run(notebookRequest(notebook.id, { intent: "new-note" }), (data) => navigate(`/documents/${data?.id}`))
            }
          >
            Blank note
          </Menu.Item>
          {notebook.nextNotes.map((target) => (
            <Menu.Item
              key={`${target.meetingId}:${target.occurrenceStart}`}
              icon={<FilePlus className="size-icon-sm" />}
              disabled={nextNote.pending}
              onSelect={() => nextNote.openOccurrence(target)}
            >
              {notebook.nextNotes.length === 1
                ? "Note for the next meeting"
                : `Note for ${target.meetingTitle} · ${formatDateShort(target.occurrenceStart)}`}
            </Menu.Item>
          ))}
          <Menu.Item icon={<FileText className="size-icon-sm" />} onSelect={() => setPanel("add-document")}>
            Existing document…
          </Menu.Item>
        </Menu>
        )}
        {notebook.canManage && show !== "add" && (
          <Menu
            align="right"
            ariaLabel="Notebook options"
            trigger={
              <button
                type="button"
                aria-label="Notebook options"
                className={iconOnly ? iconButtonClass("md") : buttonClasses("ghost", "sm")}
              >
                <MoreHorizontal className="size-icon" aria-hidden />
              </button>
            }
          >
            <Menu.Item onSelect={() => setPanel("template")}>Set template…</Menu.Item>
            <Menu.Item onSelect={() => setPanel("merge")}>Merge into…</Menu.Item>
            <Menu.Item onSelect={() => void dissolve()}>Dissolve</Menu.Item>
            <Menu.Item destructive onSelect={() => void trash()}>
              Move to trash
            </Menu.Item>
          </Menu>
        )}
      </div>

      {panel === "add-document" && (
        <AddDocumentModal
          notebookId={notebook.id}
          onClose={() => setPanel(null)}
          onAdded={() => {
            setPanel(null);
            revalidator.revalidate();
          }}
        />
      )}
      {panel === "template" && (
        <SetTemplateModal
          notebook={notebook}
          onClose={() => setPanel(null)}
          onSaved={() => {
            setPanel(null);
            toast.success("Template updated");
            revalidator.revalidate();
          }}
        />
      )}
      {panel === "merge" && (
        <NotebookPicker
          open
          heading="Merge into"
          excludeId={notebook.id}
          projectId={notebook.projectId}
          onClose={() => setPanel(null)}
          onPick={async (target) => {
            setPanel(null);
            const ok = await dialog.confirm({
              title: `Merge into “${target.title}”?`,
              description: "Every note moves there and this notebook goes away. Meetings that file here will file there.",
              confirmLabel: "Merge",
            });
            if (ok) {
              await run(notebookRequest(notebook.id, { intent: "merge-into", targetId: target.id }), () => {
                toast.success(`Merged into ${target.title}`);
                navigate(`/documents/${target.id}`);
              });
            }
          }}
        />
      )}
    </>
  );
}

function AddDocumentModal({
  notebookId,
  onClose,
  onAdded,
}: {
  notebookId: string;
  onClose: () => void;
  onAdded: () => void;
}) {
  const titleId = useId();
  const toast = useToast();
  const run = useNotebookRequest();
  const [options, setOptions] = useState<{ value: string; label: string; description?: string }[]>([]);

  async function search(query: string) {
    if (query.trim().length < 2) return;
    try {
      const res = await fetch(`/api/search?q=${encodeURIComponent(query.trim())}`, { credentials: "include" });
      if (!res.ok) return;
      const json = (await res.json()) as {
        results: { type: string; id: string; title: string; subtitle?: string }[];
      };
      setOptions(
        json.results
          .filter((r) => r.type === "document")
          .map((r) => ({ value: r.id, label: r.title || "Untitled", description: r.subtitle })),
      );
    } catch {
      toast.error("Search failed");
    }
  }

  if (typeof document === "undefined") return null;

  return createPortal(
    <Modal open onClose={onClose} labelledBy={titleId} containerClassName={modalCardClass("small")}>
      <ModalHeader titleId={titleId} title="Add an existing document" onClose={onClose} />
      <Combobox
        value=""
        options={options}
        ariaLabel="Search documents"
        placeholder="Search documents you can edit"
        emptyLabel="Type at least two letters to search"
        onQueryChange={(q) => void search(q)}
        onChange={(pageId) => void run(notebookRequest(notebookId, { intent: "add-page", pageId }), onAdded)}
      />
      <p className="mt-3 text-xs text-muted-foreground">
        The document keeps its content and becomes a tab of this notebook.
      </p>
    </Modal>,
    document.body,
  );
}

function SetTemplateModal({
  notebook,
  onClose,
  onSaved,
}: {
  notebook: NotebookView;
  onClose: () => void;
  onSaved: () => void;
}) {
  const titleId = useId();
  const run = useNotebookRequest();
  const { templates } = useNoteTemplates({ projectId: notebook.projectId });
  const [templateId, setTemplateId] = useState(notebook.templateId ?? "");
  const [saving, setSaving] = useState(false);

  if (typeof document === "undefined") return null;

  return createPortal(
    <Modal open onClose={onClose} labelledBy={titleId} containerClassName={modalCardClass("small")}>
      <ModalHeader titleId={titleId} title="Notebook template" onClose={onClose} />
      <p className="mb-3 text-sm text-muted-foreground">New notes in this notebook start from this template.</p>
      <Select
        value={templateId}
        onChange={setTemplateId}
        ariaLabel="Notebook template"
        options={[{ value: "", label: "Default template" }, ...templates.map((t) => ({ value: t.id, label: t.title }))]}
      />
      <div className="mt-6 flex items-center justify-end gap-2">
        <button type="button" onClick={onClose} className={buttonClasses("ghost")}>
          Cancel
        </button>
        <button
          type="button"
          disabled={saving}
          className={buttonClasses("primary")}
          onClick={async () => {
            setSaving(true);
            const ok = await run(
              notebookRequest(notebook.id, { intent: "set-template", templatePageId: templateId || null }),
              onSaved,
            );
            if (!ok) setSaving(false);
          }}
        >
          Save
        </button>
      </div>
    </Modal>,
    document.body,
  );
}

function SetNoteDateModal({
  tab,
  onClose,
  onSaved,
}: {
  tab: NotebookTab;
  onClose: () => void;
  onSaved: () => void;
}) {
  const titleId = useId();
  const run = useNotebookRequest();
  const [value, setValue] = useState(tab.date ?? "");
  const [saving, setSaving] = useState(false);

  if (typeof document === "undefined") return null;

  async function save(next: string | null) {
    setSaving(true);
    const ok = await run(setNoteDateRequest(tab.id, next), onSaved);
    if (!ok) setSaving(false);
  }

  return createPortal(
    <Modal open onClose={onClose} labelledBy={titleId} containerClassName={modalCardClass("small")}>
      <ModalHeader titleId={titleId} title="When did this note happen?" onClose={onClose} />
      <p className="mb-3 text-sm text-muted-foreground">
        Picks the week this note sits under in the rail.
      </p>
      <DateField mode="date" value={value} onChange={setValue} ariaLabel="Note date" />
      <div className="mt-6 flex items-center justify-between gap-2">
        <button
          type="button"
          disabled={saving || !tab.date}
          onClick={() => void save(null)}
          className={buttonClasses("ghost")}
        >
          Clear date
        </button>
        <div className="flex items-center gap-2">
          <button type="button" onClick={onClose} className={buttonClasses("ghost")}>
            Cancel
          </button>
          <button
            type="button"
            disabled={saving || !value}
            className={buttonClasses("primary")}
            onClick={() => void save(value)}
          >
            Save
          </button>
        </div>
      </div>
    </Modal>,
    document.body,
  );
}

function NotebookTitle({ notebook }: { notebook: NotebookView }) {
  const revalidator = useRevalidator();
  const run = useNotebookRequest();
  const [draft, setDraft] = useState(notebook.title);

  useEffect(() => setDraft(notebook.title), [notebook.title]);

  async function commit() {
    const next = draft.trim();
    if (!next || next === notebook.title) {
      setDraft(notebook.title);
      return;
    }
    const ok = await run(renameRequest(notebook.id, next), () => revalidator.revalidate());
    if (!ok) setDraft(notebook.title);
  }

  if (!notebook.canManage) {
    return <p className="min-w-0 flex-1 truncate px-2 text-sm font-semibold text-foreground">{notebook.title}</p>;
  }
  return (
    <TextInput
      variant="quiet"
      aria-label="Notebook title"
      className="min-w-0 flex-1 cursor-text truncate px-2 py-1 text-sm font-semibold text-foreground"
      value={draft}
      maxLength={200}
      onChange={(e) => setDraft(e.target.value)}
      onBlur={() => void commit()}
      onKeyDown={(e) => {
        if (e.key === "Enter") e.currentTarget.blur();
        if (e.key === "Escape") {
          const el = e.currentTarget;
          setDraft(notebook.title);
          requestAnimationFrame(() => el.blur());
        }
      }}
    />
  );
}

function TabMenu({
  notebook,
  tab,
  current,
  lone = false,
}: {
  notebook: NotebookView;
  tab: NotebookTab;
  current: boolean;
  lone?: boolean;
}) {
  const dialog = useDialog();
  const toast = useToast();
  const navigate = useNavigate();
  const revalidator = useRevalidator();
  const run = useNotebookRequest();
  const { offerKeepHere } = useSeriesNotebook();
  const [picking, setPicking] = useState(false);
  const [dating, setDating] = useState(false);
  const [templating, setTemplating] = useState(false);

  async function rename() {
    const next = await dialog.prompt({
      title: "Rename note",
      label: "Title",
      defaultValue: tab.label,
      confirmLabel: "Rename",
      validate: (v) => (v.trim() ? null : "Enter a title."),
    });
    if (next == null || next.trim() === tab.label) return;
    await run(renameRequest(tab.id, next), () => revalidator.revalidate());
  }

  async function detach() {
    const ok = await dialog.confirm({
      title: `Detach ${quoted(tab.label, "this note")} from the meeting?`,
      description: `“${tab.label}” becomes a plain document in the folder this notebook is in. It leaves the notebook and is no longer that meeting's note.`,
      confirmLabel: "Detach",
    });
    if (ok) await run(detachRequest(tab.id), () => revalidator.revalidate());
  }

  async function remove() {
    const ok = await dialog.confirm({
      title: `Remove ${quoted(tab.label, "this note")} from the notebook?`,
      description: `“${tab.label}” moves to the folder this notebook is in.`,
      confirmLabel: "Remove",
    });
    if (ok) {
      await run(removeFromNotebookRequest(tab.id, notebook), () => {
        toast.success("Removed from the notebook");
        revalidator.revalidate();
      });
    }
  }

  async function trashNote() {
    const ok = await dialog.confirm({
      title: `Move ${quoted(tab.label, "this note")} to Trash?`,
      description: `“${tab.label}” goes to Trash. You can restore it from there.`,
      confirmLabel: "Move to trash",
      tone: "destructive",
    });
    if (!ok) return;
    await run(notebookRequest(notebook.id, { intent: "trash-note", pageId: tab.id }), (data) => {
      toast.success("Note moved to Trash");
      const next = notebook.tabs.find((t) => t.id !== tab.id);
      if (data?.notebookTrashed || !next) navigate("/drive");
      else if (current) navigate(`/documents/${next.id}`);
      else revalidator.revalidate();
    });
  }

  return (
    <>
      <Menu
        align="right"
        ariaLabel={`Options for ${tab.label}`}
        trigger={
          <button
            type="button"
            aria-label={`Options for ${tab.label}`}
            className={lone ? buttonClasses("ghost", "sm") : cn(
              "shrink-0 rounded-full p-1 transition-opacity hover:bg-os-container-hi focus-visible:opacity-100 lg:group-hover:opacity-100 lg:group-focus-within:opacity-100",
              current ? "text-os-accent-ink" : "text-muted-foreground hover:text-foreground lg:opacity-0 lg:touch:opacity-100",
            )}
          >
            {lone ? <MoreHorizontal className="size-icon" aria-hidden /> : <EllipsisVertical className="size-icon" aria-hidden />}
          </button>
        }
      >
        <Menu.Item onSelect={() => void rename()}>Rename…</Menu.Item>
        {!tab.isNote && (
          <Menu.Item onSelect={() => setDating(true)}>{tab.date ? "Change date…" : "Set date…"}</Menu.Item>
        )}
        {!lone && tab.isNote && <Menu.Item onSelect={() => void detach()}>Detach from meeting</Menu.Item>}
        <Menu.Item onSelect={() => setPicking(true)}>Move to notebook…</Menu.Item>
        {lone && tab.isNote && <Menu.Item onSelect={() => void detach()}>Detach from meeting</Menu.Item>}
        {lone ? (
          <Menu.Item onSelect={() => setTemplating(true)}>Set template…</Menu.Item>
        ) : (
          <Menu.Item onSelect={() => void remove()}>Remove from notebook</Menu.Item>
        )}
        {notebook.canEdit && (
          <>
            <Menu.Item destructive onSelect={() => void trashNote()}>
              Move to trash
            </Menu.Item>
          </>
        )}
      </Menu>
      {templating && (
        <SetTemplateModal
          notebook={notebook}
          onClose={() => setTemplating(false)}
          onSaved={() => {
            setTemplating(false);
            toast.success("Template updated");
            revalidator.revalidate();
          }}
        />
      )}
      {dating && (
        <SetNoteDateModal
          tab={tab}
          onClose={() => setDating(false)}
          onSaved={() => {
            setDating(false);
            revalidator.revalidate();
          }}
        />
      )}
      {picking && (
        <NotebookPicker
          open
          heading="Move to notebook"
          excludeId={notebook.id}
          projectId={notebook.projectId}
          showWho
          onClose={() => setPicking(false)}
          onPick={async (target) => {
            setPicking(false);
            if (audienceChanges(notebook, target)) {
              const ok = await dialog.confirm({
                title: AUDIENCE_CHANGE_TITLE,
                description: target.who ? audienceChangeBody(target.who, target.title) : `Moving “${tab.label}” to ${target.title} changes who can open it.`,
                confirmLabel: "Move",
              });
              if (!ok) return;
            }
            await run(notebookRequest(target.id, { intent: "add-page", pageId: tab.id }), (data) => {
              toast.success(`Moved to ${target.title}`);
              navigate(`/documents/${tab.id}`);
              const offer = seriesOfferOf(data);
              if (offer) offerKeepHere(offer);
            });
          }}
        />
      )}
    </>
  );
}

// A notebook's notes as side tabs, the way a Google Doc lists its tabs: one
// document in the Drive, one tab per meeting. Collapsing only applies at lg and
// up, where the rail is a column; below that it stays a horizontal tab scroller.
type TabMark = { top: number; left: number; width: number; height: number };
/** The open tab's last position per notebook, so the highlight slides from it
 *  when opening another note remounts the rail. */
const LAST_MARKS = new Map<string, TabMark>();

export function NotebookRail({
  notebook,
  currentId,
  rail,
}: {
  notebook: NotebookView;
  currentId: string;
  /** The page's shared rail state, when the button that opens the rail lives
   *  elsewhere (above the note's title). Omitted, the rail keeps its own. */
  rail?: NotebookRailState;
}) {
  const { card } = useOsChrome();
  const own = useNotebookRailState();
  const { collapsed, sliding, collapse } = rail ?? own;
  const listRef = useRef<HTMLUListElement | null>(null);
  const remembered = LAST_MARKS.get(notebook.id) ?? null;
  const [mark, setMark] = useState<TabMark | null>(remembered);
  const [markReady, setMarkReady] = useState(Boolean(remembered));
  const firstMeasure = useRef(true);
  useLayoutEffect(() => {
    const list = listRef.current;
    if (!list) return;
    const measure = () => {
      const el = list.querySelector<HTMLElement>('[data-current="true"]');
      const next = el ? { top: el.offsetTop, left: el.offsetLeft, width: el.offsetWidth, height: el.offsetHeight } : null;
      const apply = () =>
        setMark((prev) =>
          prev && next && prev.top === next.top && prev.left === next.left && prev.width === next.width && prev.height === next.height
            ? prev
            : next,
        );
      if (next) LAST_MARKS.set(notebook.id, next);
      if (firstMeasure.current && remembered) {
        firstMeasure.current = false;
        requestAnimationFrame(apply);
      } else {
        firstMeasure.current = false;
        apply();
      }
    };
    measure();
    if (typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver(measure);
    ro.observe(list);
    return () => ro.disconnect();
  }, [currentId, notebook.tabs, notebook.id, collapsed]);
  useEffect(() => {
    if (mark && !markReady) setMarkReady(true);
  }, [mark, markReady]);
  return (
    <nav
      aria-label={notebook.title}
      className={cn(
        "flex min-w-0 shrink-0 flex-col gap-3 lg:sticky lg:top-4",
        // Collapsed, the rail is gone at lg and up: the button above the
        // note's title opens it, and the page keeps the width. Below lg it
        // stays the horizontal tab scroller.
        // mt-4 matches the pt-4 DocumentEditor puts above the doc card so the two tops line up.
        cn(card, "p-3 lg:mt-4 lg:w-60"),
        collapsed && "lg:hidden",
        // Opened from its button, the card slides in from the left edge.
        sliding && !collapsed && "os-enter-slide-left",
      )}
    >
      <div className="contents">
        {/* The name keeps most of the row (only the two quiet icons beside
            it); Add lives as its own row at the foot of the tab list. */}
        <div className="flex items-center gap-1">
          <NotebookTitle notebook={notebook} />
          <NotebookControls notebook={notebook} iconOnly show="options" />
          <IconButton
            label="Hide tabs"
            icon={PanelLeftClose}
            className="hidden shrink-0 lg:inline-flex"
            onClick={collapse}
          />
        </div>
        <ul ref={listRef} className="relative flex gap-1 overflow-x-auto lg:max-h-[70vh] lg:flex-col lg:gap-0.5 lg:overflow-x-hidden lg:overflow-y-auto">
          {mark && (
            <span
              aria-hidden
              data-testid="notebook-rail-mark"
              className={cn(
                "pointer-events-none absolute rounded-os-item bg-os-accent-ink/25 motion-reduce:transition-none",
                markReady && "transition-[top,left,width,height] duration-slide",
              )}
              style={{ top: mark.top, left: mark.left, width: mark.width, height: mark.height }}
            />
          )}
          {notebook.tabs.map((tab, i) => {
            const current = tab.id === currentId;
            const newWeek = tab.week !== null && tab.week !== notebook.tabs[i - 1]?.week;
            return (
              <Fragment key={tab.id}>
                {newWeek && (
                  <li
                    role="presentation"
                    data-testid="notebook-rail-week"
                    className={cn("hidden items-center gap-2 px-3 pb-1 lg:flex", i > 0 && "pt-3")}
                  >
                    <span className="whitespace-nowrap text-xs font-bold uppercase tracking-wider text-os-muted">
                      {tab.week}
                    </span>
                    <span aria-hidden className="h-px flex-1 bg-muted" />
                  </li>
                )}
                <li
                  data-current={current ? "true" : undefined}
                  className={cn(
                    "group relative flex shrink-0 items-center rounded-os-item pr-1 transition-[background-color,transform] motion-safe:active:scale-[0.98]",
                    !current && "hover:bg-muted",
                  )}
                >
                  <Link
                    to={`/documents/${tab.id}`}
                    aria-current={current ? "page" : undefined}
                    className={cn(
                      "flex min-w-0 flex-1 items-center rounded-os-item py-2 pl-3 pr-2 text-sm",
                      current ? "font-medium text-os-accent-ink" : "text-foreground",
                    )}
                  >
                    <span className="min-w-0">
                      <Truncated text={tab.label} />
                      {tab.meeting && <span className="block truncate text-xs text-muted-foreground">{tab.meeting}</span>}
                    </span>
                  </Link>
                  {notebook.canManage && <TabMenu notebook={notebook} tab={tab} current={current} />}
                </li>
              </Fragment>
            );
          })}
          {/* The Add entry closes the list itself, shaped like the page rows,
              so it's right under the last page rather than off in the chrome. */}
          <li className="shrink-0 lg:w-full">
            <NotebookControls notebook={notebook} show="add" addRow />
          </li>
        </ul>
      </div>
    </nav>
  );
}

/** The folded rail as a button above the note's title: its tab count, and a
 *  click that slides the tabs back in from the left. Only at lg and up, where
 *  the rail is a column; renders nothing while the rail is open. */
export function NotebookRailToggle({ count, rail }: { count: number; rail: NotebookRailState }) {
  if (!rail.collapsed) return null;
  return (
    <div data-testid="notebook-rail-strip" className="hidden lg:flex">
      <button
        type="button"
        aria-label={`Show ${count} ${count === 1 ? "tab" : "tabs"}`}
        onClick={rail.expand}
        className="inline-flex items-center gap-2 rounded-full bg-muted px-3 py-2 text-foreground transition-[background-color,transform] hover:bg-os-container-hi motion-safe:active:scale-[0.98] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
      >
        <List className="size-icon" aria-hidden />
        <span data-testid="notebook-rail-count" className="text-sm font-semibold tabular-nums">
          {count}
        </span>
      </button>
    </div>
  );
}

/** What sits under a note's title besides the shell's trail: why a meeting lets the
 *  viewer edit, and, for a one-note notebook whose rail is hidden, the same Add and
 *  ⋯ menus the rail would carry. Nothing at all otherwise. */
export function NoteLocationLine({
  notebook,
  editViaMeeting,
  showControls,
}: {
  notebook: NotebookView;
  editViaMeeting: boolean;
  showControls: boolean;
}) {
  const info = notebook.meetingInfo ?? null;
  const lone = showControls && notebook.canManage && notebook.tabs.length === 1 ? notebook.tabs[0]! : null;
  if (!editViaMeeting && !(showControls && notebook.canEdit) && !lone && !info?.restricted && !info?.rule) return null;
  return (
    <div className="flex flex-wrap items-center gap-2 text-sm text-muted-foreground" data-testid="note-location">
      {editViaMeeting && <InfoTip content="You can edit because you're on this meeting." />}
      {info?.restricted && (
        <span className="inline-flex items-center gap-2" data-testid="note-restricted">
          <NoteFaces people={info.restricted.people} total={info.restricted.total} />
          <span>{restrictedLine(info.restricted.total)}</span>
        </span>
      )}
      {info?.rule && <SeriesRuleLine rule={info.rule} />}
      {showControls && <NotebookControls notebook={notebook} show={lone ? "add" : "all"} />}
      {lone && <TabMenu notebook={notebook} tab={lone} current lone />}
    </div>
  );
}

function SeriesRuleLine({ rule }: { rule: NonNullable<NoteMeetingInfo["rule"]> }) {
  const { unsetNotebook } = useSeriesNotebook();
  return (
    <span className="inline-flex items-center gap-2" data-testid="note-series-rule">
      <span>{ruleLine(rule)}</span>
      {rule.canStop && (
        <button
          type="button"
          onClick={() => void unsetNotebook(rule.meetingId)}
          className="text-os-accent-ink underline underline-offset-2 hover:text-os-accent-hover"
        >
          Stop
        </button>
      )}
    </span>
  );
}
