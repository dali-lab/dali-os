import { quoted } from "~/lib/confirm-copy";
import { Notice } from "~/components/ui/Notice";
import { useId, useRef, useState, type ReactNode } from "react";
import { Form, Link, useFetcher, useRevalidator, useSubmit } from "react-router";
import {
  FileText,
  Folder,
  Paperclip,
  Users,
  Plus,
  Upload,
  MoreHorizontal,
  Pencil,
  Trash2,
  FolderInput,
  type LucideIcon,
} from "lucide-react";
import { Select, type SelectOption, Menu } from "~/components/ui/floating";
import { AddFormModal } from "./AddFormModal";
import { useCloseOnSave } from "./manage/use-close-on-save";
import { useFormDirty } from "~/hooks/useFormDirty";
import { Button } from "~/components/ui/Button";
import { Drawer } from "~/components/ui/Drawer";
import { ModalFooter, useDialogDirty } from "~/components/Modal";
import { SectionHeading } from "~/components/SectionHeading";
import { ROWS_CLASS, ROW_CLASS } from "~/components/ui/Table";
import { cn } from "~/lib/cn";
import { useDialog } from "~/components/ui/dialog";
import { DocEditor } from "~/components/doc";
import { PresenceProvider } from "~/components/collab/PresenceProvider";
import { formatDeadline } from "~/lib/display";
import { toDatetimeLocal } from "./OfferingFields";
import { DateField } from "~/components/ui/DateField";
import { TextInput } from "~/components/ui/TextInput";
import { FavoriteStar } from "~/components/FavoriteStar";
import { uploadFileToS3 } from "~/lib/upload-client";
import { summarizeFailures, uploadAll } from "~/lib/upload-batch";
import { useActionErrorToast } from "~/lib/useActionErrorToast";
import { IconButton } from "~/components/ui/IconButton";

const LABEL = "os-field-label";

export function ManageMaterials({
  offeringId,
  materials,
  files = [],
  workspaceDocs,
  sessions = [],
  favoriteIds = [],
}: {
  offeringId: string;
  materials: {
    id: string;
    title: string;
    isFolder: boolean;
    /** Session this material is linked to (null = offering-wide). */
    sessionId: string | null;
    children: { id: string; title: string; sessionId: string | null }[];
  }[];
  /** Uploaded S3-backed files for this offering. folderPageId nests them under
   *  a materials folder (a Page id); null/unmatched = the offering root.
   *  sessionId places the file on the student timeline (null = whole offering). */
  files?: {
    id: string;
    title: string;
    href: string;
    folderPageId: string | null;
    sessionId: string | null;
  }[];
  workspaceDocs: { id: string; title: string; sessionId?: string | null }[];
  sessions?: { id: string; sequence: number }[];
  /** Page ids the viewer has starred, for the per-row favorite toggle. */
  favoriteIds?: string[];
}) {
  const [addPageOpen, setAddPageOpen] = useState(false);
  const [addFolderOpen, setAddFolderOpen] = useState(false);
  const [addDocOpen, setAddDocOpen] = useState(false);
  const favorites = new Set(favoriteIds);
  const folders = materials.filter((m) => m.isFolder);

  // File upload: hidden input triggered by the "Upload files" button.
  const fileInputRef = useRef<HTMLInputElement>(null);
  const revalidator = useRevalidator();
  const [uploading, setUploading] = useState(false);
  const [uploadError, setUploadError] = useState<string | null>(null);

  async function uploadMaterial(file: File) {
    const meta = await uploadFileToS3(file, `offering/${offeringId}/materials`);
    const res = await fetch(`/api/education/${offeringId}/files`, {
      method: "POST",
      credentials: "include",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ title: file.name, ...meta }),
    });
    if (!res.ok) {
      const body = (await res.json().catch(() => ({}))) as { error?: string };
      throw new Error(body.error ?? "Failed to register file");
    }
  }

  async function handleFileChange(e: React.ChangeEvent<HTMLInputElement>) {
    const picked = Array.from(e.target.files ?? []);
    e.target.value = "";
    if (picked.length === 0) return;
    setUploading(true);
    setUploadError(null);
    const failed = await uploadAll(picked, uploadMaterial);
    setUploadError(summarizeFailures(failed, picked.length));
    setUploading(false);
    if (failed.length < picked.length) revalidator.revalidate();
  }

  // Drag a material (a page) or an uploaded file onto a folder to file it, or
  // onto the top-level strip to pull it back out. Folders don't move — they're
  // always top-level. The dragged item carries its kind so the drop posts the
  // right intent (pages reparent via parentPageId, files via folderPageId).
  const moveFetcher = useFetcher();
  // Session-change fetcher for per-row session select.
  const sessionFetcher = useFetcher();
  // Both settle silently on failure (the item just snaps back) — surface the
  // reason instead.
  useActionErrorToast(moveFetcher.data as { error?: string } | undefined, {
    fallback: "Couldn't move that item. Please try again.",
  });
  useActionErrorToast(sessionFetcher.data as { error?: string } | undefined, {
    fallback: "Couldn't update the session. Please try again.",
  });

  // Rename/delete for a material page, folder, or uploaded file — mirrors the
  // standard Drive's per-item actions. Deletes soft-archive the item; the
  // fetcher's revalidation refreshes the list.
  const dialog = useDialog();
  const mutateFetcher = useFetcher();
  useActionErrorToast(mutateFetcher.data as { error?: string } | undefined, {
    fallback: "Couldn't update that item. Please try again.",
  });

  async function renameItem(kind: "page" | "file", id: string, current: string) {
    const title = await dialog.prompt({
      title: "Rename",
      label: "Name",
      defaultValue: current,
      confirmLabel: "Rename",
      validate: (v) => (v.trim() ? null : "Name is required"),
    });
    if (title == null) return;
    mutateFetcher.submit(
      kind === "file"
        ? { intent: "rename-file", fileId: id, title }
        : { intent: "rename-page", pageId: id, title },
      { method: "post" },
    );
  }

  async function deleteItem(
    kind: "page" | "file",
    id: string,
    label: string,
    isFolder = false,
  ) {
    const ok = await dialog.confirm({
      title: `Delete ${quoted(label, isFolder ? "this folder" : "this item")}?`,
        description: isFolder
        ? `"${label}" will be removed. Empty the folder first if it still holds items.`
        : `"${label}" will be removed from the course materials.`,
      confirmLabel: "Delete",
      tone: "destructive",
    });
    if (!ok) return;
    mutateFetcher.submit(
      kind === "file"
        ? { intent: "delete-file", fileId: id }
        : { intent: "delete-page", pageId: id },
      { method: "post" },
    );
  }
  const [dragged, setDragged] = useState<{ id: string; kind: "page" | "file" } | null>(null);
  const [dropTarget, setDropTarget] = useState<string | "root" | null>(null);

  function move(item: { id: string; kind: "page" | "file" }, target: string | null) {
    setDragged(null);
    setDropTarget(null);
    moveFetcher.submit(
      item.kind === "file"
        ? { intent: "move-file", fileId: item.id, folderId: target ?? "" }
        : { intent: "move-page", pageId: item.id, parentPageId: target ?? "" },
      { method: "post" },
    );
  }

  const moveTo = (id: string, kind: "page" | "file", parentId: string | null): MoveTo | undefined => {
    const options = [
      ...(parentId ? [{ id: null, label: "Top level" }] : []),
      ...folders.filter((f) => f.id !== parentId).map((f) => ({ id: f.id, label: f.title })),
    ];
    if (folders.length === 0 || options.length === 0) return undefined;
    return { options, onMove: (target) => move({ id, kind }, target) };
  };

  const dropProps = (target: string | "root") => ({
    onDragOver: (e: React.DragEvent) => {
      if (!dragged) return;
      e.preventDefault();
      e.dataTransfer.dropEffect = "move";
      if (dropTarget !== target) setDropTarget(target);
    },
    onDragLeave: () => setDropTarget((t) => (t === target ? null : t)),
    onDrop: (e: React.DragEvent) => {
      if (!dragged) return;
      e.preventDefault();
      e.stopPropagation();
      move(dragged, target === "root" ? null : target);
    },
  });

  const dragProps = (id: string, kind: "page" | "file") => ({
    draggable: true,
    onDragStart: (e: React.DragEvent) => {
      setDragged({ id, kind });
      e.dataTransfer.effectAllowed = "move";
      e.dataTransfer.setData("text/plain", id);
    },
    onDragEnd: () => {
      setDragged(null);
      setDropTarget(null);
    },
  });
  const empty = materials.length === 0 && workspaceDocs.length === 0 && files.length === 0;

  const sessionOptions: SelectOption[] = [
    { value: "", label: "Whole course" },
    ...sessions.map((s) => ({ value: s.id, label: `Session ${s.sequence}` })),
  ];

  const sessionPicker = (id: string, kind: "page" | "file", sessionId: string | null) =>
    sessions.length > 0 ? (
      <SessionSelect
        sessionId={sessionId}
        options={sessionOptions}
        onPick={(next) =>
          sessionFetcher.submit(
            kind === "page"
              ? { intent: "set-material-session", pageId: id, sessionId: next }
              : { intent: "set-file-session", fileId: id, sessionId: next },
            { method: "post" },
          )
        }
      />
    ) : null;

  // Split uploaded files into ones filed inside a materials folder and loose
  // ones at the offering root, so a PDF dragged into a folder renders there.
  const folderIds = new Set(folders.map((f) => f.id));
  const filesByFolder = new Map<string, typeof files>();
  const rootFiles: typeof files = [];
  for (const f of files) {
    if (f.folderPageId && folderIds.has(f.folderPageId)) {
      const list = filesByFolder.get(f.folderPageId) ?? [];
      list.push(f);
      filesByFolder.set(f.folderPageId, list);
    } else {
      rootFiles.push(f);
    }
  }

  return (
    <section className="flex flex-col gap-3">
      <SectionHeading
        title="Materials"
        actions={
          <>
          <input
            ref={fileInputRef}
            type="file"
            multiple
            className="hidden"
            onChange={handleFileChange}
            aria-hidden
          />
          <Menu
            align="right"
            ariaLabel="Add material"
            trigger={
              <Button variant="secondary" size="sm" pending={uploading}>
                <Plus className="size-icon-sm" aria-hidden />
                Add material
              </Button>
            }
          >
            <Menu.Item
              icon={<FileText className="size-icon-sm" />}
              onSelect={() => setAddPageOpen(true)}
            >
              New page
            </Menu.Item>
            <Menu.Item
              icon={<Folder className="size-icon-sm" />}
              onSelect={() => setAddFolderOpen(true)}
            >
              New folder
            </Menu.Item>
            <Menu.Item
              icon={<Users className="size-icon-sm" />}
              onSelect={() => setAddDocOpen(true)}
            >
              New shared doc
            </Menu.Item>
            <Menu.Item
              icon={<Upload className="size-icon-sm" />}
              onSelect={() => fileInputRef.current?.click()}
            >
              Upload files
            </Menu.Item>
          </Menu>
          </>
        }
      />
      {uploadError && (
        <Notice tone="danger">
          {uploadError}
        </Notice>
      )}

      {empty ? (
        <p className="rounded-os-card border border-border bg-card px-5 py-4 text-sm text-muted-foreground">
          No materials yet. Students read pages and files, and can edit shared docs together.
        </p>
      ) : (
        <ul
          {...dropProps("root")}
          className={cn(ROWS_CLASS, "divide-y divide-border", dropTarget === "root" && "ring-2 ring-inset ring-os-accent-ink")}
        >
          {materials.map((p) => (
            <li
              key={p.id}
              {...(p.isFolder ? dropProps(p.id) : dragProps(p.id, "page"))}
              className={`px-4 py-2.5 ${p.isFolder ? "" : "cursor-grab active:cursor-grabbing"} ${
                dragged?.id === p.id ? "opacity-50" : ""
              } ${dropTarget === p.id ? "bg-os-accent-ink/10" : ""}`}
            >
              {p.isFolder ? (
                // A folder is a container, so it gets no link — only the
                // materials inside it open.
                <div className="flex items-center gap-2">
                  <Folder className="size-icon shrink-0 text-muted-foreground" aria-hidden />
                  <span className="text-sm font-medium text-foreground">{p.title}</span>
                  <span className="text-sm text-muted-foreground">
                    {p.children.length} {p.children.length === 1 ? "item" : "items"}
                  </span>
                  <div className="ml-auto">
                    <RowMenu
                      onRename={() => renameItem("page", p.id, p.title)}
                      onDelete={() => deleteItem("page", p.id, p.title, true)}
                    />
                  </div>
                </div>
              ) : (
                <div className="flex items-center justify-between gap-3">
                  <DocRow
                    id={p.id}
                    session={sessionPicker(p.id, "page", p.sessionId)}
                    title={p.title}
                    kind="material"
                    favorited={favorites.has(p.id)}
                    onRename={() => renameItem("page", p.id, p.title)}
                    onDelete={() => deleteItem("page", p.id, p.title)}
                    moveTo={moveTo(p.id, "page", null)}
                  />
                </div>
              )}
              {(p.children.length > 0 || (filesByFolder.get(p.id)?.length ?? 0) > 0) && (
                <ul className="mt-2 ml-6 flex flex-col gap-1.5">
                  {p.children.map((c) => (
                    <li
                      key={c.id}
                      {...dragProps(c.id, "page")}
                      className={`cursor-grab active:cursor-grabbing ${
                        dragged?.id === c.id ? "opacity-50" : ""
                      }`}
                    >
                      <div className="flex items-center justify-between gap-3">
                        <DocRow
                          id={c.id}
                          session={sessionPicker(c.id, "page", c.sessionId)}
                          title={c.title}
                          kind="material"
                          favorited={favorites.has(c.id)}
                          onRename={() => renameItem("page", c.id, c.title)}
                          onDelete={() => deleteItem("page", c.id, c.title)}
                          moveTo={moveTo(c.id, "page", p.id)}
                        />
                      </div>
                    </li>
                  ))}
                  {(filesByFolder.get(p.id) ?? []).map((f) => (
                    <li
                      key={f.id}
                      {...dragProps(f.id, "file")}
                      className={`cursor-grab active:cursor-grabbing ${
                        dragged?.id === f.id ? "opacity-50" : ""
                      }`}
                    >
                      <div className="flex items-center justify-between gap-3">
                        <FileRow
                          href={f.href}
                          session={sessionPicker(f.id, "file", f.sessionId)}
                          title={f.title}
                          onRename={() => renameItem("file", f.id, f.title)}
                          onDelete={() => deleteItem("file", f.id, f.title)}
                          moveTo={moveTo(f.id, "file", p.id)}
                        />
                      </div>
                    </li>
                  ))}
                </ul>
              )}
            </li>
          ))}
          {/* Loose uploaded files (S3-backed) at the offering root — draggable
              into any folder above. Files filed inside a folder render nested. */}
          {rootFiles.map((f) => (
            <li
              key={f.id}
              {...dragProps(f.id, "file")}
              className={`px-4 py-2.5 cursor-grab active:cursor-grabbing ${
                dragged?.id === f.id ? "opacity-50" : ""
              }`}
            >
              <div className="flex items-center justify-between gap-3">
                <FileRow
                  href={f.href}
                  session={sessionPicker(f.id, "file", f.sessionId)}
                  title={f.title}
                  onRename={() => renameItem("file", f.id, f.title)}
                  onDelete={() => deleteItem("file", f.id, f.title)}
                  moveTo={moveTo(f.id, "file", null)}
                />
              </div>
            </li>
          ))}
          {workspaceDocs.map((d) => (
            <li key={d.id} className="px-4 py-2.5">
              <DocRow
                id={d.id}
                title={d.title}
                kind="shared"
                favorited={favorites.has(d.id)}
                onRename={() => renameItem("page", d.id, d.title)}
                onDelete={() => deleteItem("page", d.id, d.title)}
                session={sessionPicker(d.id, "page", d.sessionId ?? null)}
              />
            </li>
          ))}
        </ul>
      )}

      <AddFormModal
        open={addPageOpen}
        onClose={() => setAddPageOpen(false)}
        title="New page"
        subtitle="Students can read this page."
        intent="create-page"
        submitLabel="Add page"
      >
        <label className="block">
          <span className={LABEL}>Title</span>
          <TextInput
            name="title"
            required
            placeholder="Session 1 slides and notes"
            className="mt-1"
          />
        </label>
        {sessions.length > 0 && (
          <label className="block">
            <span className={LABEL}>Session (optional)</span>
            <Select
              name="sessionId"
              defaultValue=""
              placeholder="Whole course"
              options={sessionOptions}
              buttonClassName="w-full"
            />
          </label>
        )}
        <label className="block">
          <span className={LABEL}>Folder (optional)</span>
          <Select
            name="parentPageId"
            defaultValue=""
            placeholder="Top level"
            options={[
              { value: "", label: "Top level" },
              ...folders.map((f) => ({ value: f.id, label: f.title })),
            ]}
            buttonClassName="w-full"
          />
        </label>
      </AddFormModal>

      <AddFormModal
        open={addFolderOpen}
        onClose={() => setAddFolderOpen(false)}
        title="New folder"
        subtitle="Groups materials. Students see what is inside it."
        intent="create-page"
        submitLabel="Add folder"
        hiddenFields={{ kind: "Folder" }}
      >
        <label className="block">
          <span className={LABEL}>Folder name</span>
          <TextInput
            name="title"
            required
            placeholder="Week 1"
            className="mt-1"
          />
        </label>
      </AddFormModal>

      <AddFormModal
        open={addDocOpen}
        onClose={() => setAddDocOpen(false)}
        title="New shared doc"
        subtitle="Enrolled students can edit this one together."
        intent="create-page"
        submitLabel="Add shared doc"
        hiddenFields={{ studentEditable: "true" }}
      >
        <label className="block">
          <span className={LABEL}>Title</span>
          <TextInput
            name="title"
            required
            placeholder="Workshop scratchpad"
            className="mt-1"
          />
        </label>
      </AddFormModal>
    </section>
  );
}

function SessionSelect({
  sessionId,
  options,
  onPick,
}: {
  sessionId: string | null;
  options: SelectOption[];
  onPick: (sessionId: string) => void;
}) {
  const [value, setValue] = useState(sessionId ?? "");
  return (
    <Select
      value={value}
      options={options}
      onChange={(v) => {
        setValue(v);
        onPick(v);
      }}
      buttonClassName="w-36"
      ariaLabel="Shown with"
    />
  );
}

type MoveTo = { options: { id: string | null; label: string }[]; onMove: (target: string | null) => void };

function RowMenu({
  onRename,
  onDelete,
  moveTo,
}: {
  onRename?: () => void;
  onDelete?: () => void;
  moveTo?: MoveTo;
}) {
  if (!onRename && !onDelete && !moveTo) return null;
  return (
    <Menu
      align="right"
      ariaLabel="Item actions"
      trigger={
        <IconButton label="Item actions" icon={MoreHorizontal} size="md" />
      }
    >
      {onRename && (
        <Menu.Item icon={<Pencil className="size-icon-sm" />} onSelect={onRename}>
          Rename
        </Menu.Item>
      )}
      {moveTo && (
        <Menu.Sub label="Move to" icon={<FolderInput className="size-icon-sm" />}>
          {moveTo.options.map((o) => (
            <Menu.Item key={o.id ?? "top"} onSelect={() => moveTo.onMove(o.id)}>
              {o.label}
            </Menu.Item>
          ))}
        </Menu.Sub>
      )}
      {onDelete && (
        <Menu.Item destructive icon={<Trash2 className="size-icon-sm" />} onSelect={onDelete}>
          Delete
        </Menu.Item>
      )}
    </Menu>
  );
}

function MaterialRow({
  icon: Icon,
  link,
  note,
  star,
  session,
  ...menu
}: {
  icon: LucideIcon;
  link: ReactNode;
  note?: string;
  star?: ReactNode;
  session?: ReactNode;
  onRename?: () => void;
  onDelete?: () => void;
  moveTo?: MoveTo;
}) {
  return (
    <div className="flex min-w-0 flex-1 flex-wrap items-center gap-x-3 gap-y-1">
      <div className="flex min-w-0 flex-1 basis-40 items-center gap-2.5 text-sm">
        <Icon className="size-icon shrink-0 text-muted-foreground" aria-hidden />
        {link}
        {note && <span className="shrink-0 text-xs text-muted-foreground">{note}</span>}
      </div>
      <div className="flex shrink-0 items-center gap-1">
        {session}
        {star}
        <RowMenu {...menu} />
      </div>
    </div>
  );
}

const MATERIAL_LINK = "truncate font-medium text-foreground hover:underline";

type RowActions = { session?: ReactNode; onRename?: () => void; onDelete?: () => void; moveTo?: MoveTo };

function FileRow({ href, title, ...row }: { href: string; title: string } & RowActions) {
  return (
    <MaterialRow
      icon={Paperclip}
      link={
        <a href={href} target="_blank" rel="noopener noreferrer" className={MATERIAL_LINK}>
          {title}
        </a>
      }
      note="File"
      {...row}
    />
  );
}

function DocRow({
  id,
  title,
  kind,
  favorited = false,
  ...row
}: { id: string; title: string; kind: "material" | "shared"; favorited?: boolean } & RowActions) {
  return (
    <MaterialRow
      icon={kind === "shared" ? Users : FileText}
      link={
        <Link to={`/documents/${id}`} className={MATERIAL_LINK}>
          {title}
        </Link>
      }
      note={kind === "shared" ? "Students can edit" : undefined}
      star={<FavoriteStar pageId={id} favorited={favorited} />}
      {...row}
    />
  );
}

export type ManageAssignment = {
  id: string;
  title: string;
  dueAt: string | Date | null;
  submissionType: "Text" | "File" | "Mixed" | "Link" | "Doc" | "Complete";
  instructionsDocId: string | null;
  sessionId: string | null;
  sessionSequence: number | null;
  /** Null = complete/incomplete; non-null = numeric grading out of this many points. */
  points: number | null;
  _count: { submissions: number };
  handedIn: number;
};

const SUBMISSION_TYPES: SelectOption[] = [
  { value: "Text", label: "Text" },
  { value: "File", label: "File" },
  { value: "Mixed", label: "Text and files" },
  { value: "Link", label: "Link" },
  { value: "Doc", label: "Document in DALI OS" },
  { value: "Complete", label: "Mark as done" },
];

export function ManageAssignments({
  assignments,
  sessions,
  studentCount,
  collabToken,
  userName,
}: {
  assignments: ManageAssignment[];
  sessions: { id: string; sequence: number }[];
  studentCount: number;
  collabToken: string | null;
  userName: string;
}) {
  const { confirm } = useDialog();
  const submit = useSubmit();
  const [addOpen, setAddOpen] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const editing = assignments.find((a) => a.id === editingId) ?? null;

  const remove = async (a: ManageAssignment) => {
    const ok = await confirm({
      title: `Delete ${quoted(a.title, "this assignment")}?`,
      description: "This can't be undone.",
      confirmLabel: "Delete",
      tone: "destructive",
    });
    if (ok) void submit({ intent: "delete-assignment", assignmentId: a.id }, { method: "post" });
  };

  return (
    <section className="flex flex-col gap-3">
      <SectionHeading
        title="Assignments"
        actions={
          <Button variant="secondary" size="sm" onClick={() => setAddOpen(true)}>
            <Plus className="size-icon-sm" aria-hidden />
            Add assignment
          </Button>
        }
      />
      {assignments.length === 0 ? (
        <p className="rounded-os-card border border-border bg-card px-5 py-4 text-sm text-muted-foreground">
          No assignments yet. Students see each one with its session.
        </p>
      ) : (
        <ul className={ROWS_CLASS}>
          {assignments.map((a) => (
            <li key={a.id} className={cn(ROW_CLASS, "flex flex-wrap items-center gap-x-4 gap-y-1 px-5 py-2.5 text-sm")}>
              <div className="min-w-0 flex-1 basis-48">
                <button type="button" onClick={() => setEditingId(a.id)} className="block max-w-full truncate text-left font-medium text-foreground hover:underline">
                  {a.title}
                </button>
                <p className="text-xs text-muted-foreground">
                  {[
                    a.sessionSequence === null ? "Whole course" : `Session ${a.sessionSequence}`,
                    a.dueAt ? `due ${formatDeadline(a.dueAt)}` : "no due date",
                  ].join(", ")}
                </p>
              </div>
              <span className="text-muted-foreground">
                {a.handedIn} of {studentCount} handed in
              </span>
              <Link to={`/education/manage/assignments/${a.id}`} className="font-semibold text-os-accent-ink hover:underline">
                Open submissions
              </Link>
              <Menu
                align="right"
                ariaLabel={`Actions for ${a.title}`}
                trigger={<IconButton label={`Actions for ${a.title}`} icon={MoreHorizontal} size="md" />}
              >
                <Menu.Item icon={<Pencil className="size-icon-sm" />} onSelect={() => setEditingId(a.id)}>
                  Edit
                </Menu.Item>
                {a._count.submissions === 0 && (
                  <Menu.Item destructive icon={<Trash2 className="size-icon-sm" />} onSelect={() => void remove(a)}>
                    Delete
                  </Menu.Item>
                )}
              </Menu>
            </li>
          ))}
        </ul>
      )}

      {editing && (
        <AssignmentDrawer key={editing.id} assignment={editing} collabToken={collabToken} userName={userName} onClose={() => setEditingId(null)} />
      )}

      <AddFormModal
        open={addOpen}
        onClose={() => setAddOpen(false)}
        title="Add assignment"
        intent="create-assignment"
        submitLabel="Add assignment"
      >
        <AssignmentFields />
        <label className="block">
          <span className={LABEL}>Session (optional)</span>
          <Select
            name="sessionId"
            defaultValue=""
            placeholder="Whole course"
            options={[
              { value: "", label: "Whole course" },
              ...sessions.map((s) => ({ value: s.id, label: `Session ${s.sequence}` })),
            ]}
            buttonClassName="w-full"
          />
        </label>
      </AddFormModal>
    </section>
  );
}

function AssignmentFields({ values }: { values?: ManageAssignment }) {
  return (
    <>
      <label className="block">
        <span className={LABEL}>Title</span>
        <TextInput name="title" required defaultValue={values?.title} placeholder="Build a landing page" className="mt-1 w-full" />
      </label>
      <div className="grid gap-4 sm:grid-cols-2">
        <label className="block">
          <span className={LABEL}>Due (optional)</span>
          <DateField
            mode="datetime-local"
            name="dueAt"
            defaultValue={values?.dueAt ? toDatetimeLocal(values.dueAt) : ""}
            className="w-full"
            ariaLabel="Due (optional)"
          />
          <span className="os-field-hint block">Eastern time.</span>
        </label>
        <label className="block">
          <span className={LABEL}>Students hand in</span>
          <Select name="submissionType" defaultValue={values?.submissionType ?? "Mixed"} options={SUBMISSION_TYPES} buttonClassName="w-full" />
        </label>
        <label className="block">
          <span className={LABEL}>Points (optional)</span>
          <TextInput type="number" name="points" min={1} defaultValue={values?.points ?? ""} className="mt-1 w-full" />
          <span className="os-field-hint block">Leave this empty to grade as done or not done.</span>
        </label>
      </div>
    </>
  );
}

function AssignmentDrawer({
  assignment,
  collabToken,
  userName,
  onClose,
}: {
  assignment: ManageAssignment;
  collabToken: string | null;
  userName: string;
  onClose: () => void;
}) {
  const formId = useId();
  const { Form, pending, error } = useCloseOnSave(onClose);
  return (
    <Drawer
      open
      onClose={onClose}
      title={assignment.title}
      footer={
        <ModalFooter onCancel={onClose}>
          <Button type="submit" form={formId} pending={pending}>
            Save
          </Button>
        </ModalFooter>
      }
    >
      <div className="flex min-h-0 flex-1 flex-col gap-5 overflow-y-auto px-6 pb-6">
        <AssignmentForm id={formId} Form={Form} assignment={assignment} saving={pending} error={error} />
        <section className="flex flex-col gap-2">
          <SectionHeading level={3} title="Instructions" hint="Saves as you type" />
          {collabToken && assignment.instructionsDocId ? (
            <PresenceProvider pageId={`eduassignment:${assignment.id}`} token={collabToken} userName={userName}>
              <DocEditor
                features="notes"
                aiEnabled
                collab={{ documentName: assignment.instructionsDocId, token: collabToken, userName }}
                placeholder="What students build or hand in"
                className="rounded-os-item border border-border"
              />
            </PresenceProvider>
          ) : (
            <p className="text-sm text-muted-foreground">Sign in again to edit the instructions.</p>
          )}
        </section>
      </div>
    </Drawer>
  );
}

function AssignmentForm({
  id,
  Form,
  assignment,
  saving,
  error,
}: {
  id: string;
  Form: ReturnType<typeof useCloseOnSave>["Form"];
  assignment: ManageAssignment;
  saving: boolean;
  error: string | null;
}) {
  const { dirty, formRef } = useFormDirty({ saving, error });
  useDialogDirty(dirty);
  return (
    <Form id={id} ref={formRef} method="post" className="os-form flex flex-col gap-4">
      <input type="hidden" name="intent" value="update-assignment" />
      <input type="hidden" name="assignmentId" value={assignment.id} />
      <AssignmentFields values={assignment} />
      {error && <Notice tone="danger">{error}</Notice>}
    </Form>
  );
}
