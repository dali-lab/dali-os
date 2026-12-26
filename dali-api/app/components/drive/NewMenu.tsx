import { FileText, ClipboardList, FileSignature, FolderOpen, Plus, ChevronDown, LayoutTemplate, Upload, Shapes, Presentation, NotebookPen } from "lucide-react";
import { useState, useRef } from "react";
import type { ReactNode } from "react";
import { Button } from "~/components/ui/Button";
import { useToast } from "~/components/ui/toast";
import { uploadEditorImage, uploadErrorMessage } from "~/components/doc/upload";
import { stashImport } from "~/components/slides/pptx/pending-import";
import { parsePptxFile, PPTX_ACCEPT, PptxImportError, uploadImages, validatePptxFile } from "~/components/slides/pptx/import-client";
import { Menu } from "~/components/ui/floating";
import { createNotebookRequest, sendJson } from "~/components/notebooks/notebook-requests";
import { NewDeckFromTemplate } from "~/components/slides/templates/NewDeckFromTemplate";
import { applyTemplateToDeck, type TemplateRow as SlideTemplateRow } from "~/components/slides/templates/templates-client";
import { pageOpenHref } from "~/drive/lib/page-href";
import type { DriveScope } from "~/routes/drive.hub";
import { scopeKindOf, resolveWorkspaceId, educationCreateBlock, groupRootBlock, formPlacement, type ScopeActions } from "~/components/drive/scope-actions";

// Disabled menu items can't show a tooltip, so the reason renders inline.
export function CreateLabel({
  testId,
  blockedReason,
  children,
}: {
  testId: string;
  blockedReason: string | null;
  children: ReactNode;
}) {
  return (
    <span data-testid={testId} className={blockedReason ? "flex flex-col opacity-60" : undefined}>
      {children}
      {blockedReason && <span className="text-xs text-muted-foreground">{blockedReason}</span>}
    </span>
  );
}

export type NotebookPlacement =
  | { kind: "ready"; workspaceType: "Lab" | "Core" | "Project"; workspaceId: string | null; parentPageId: string | null }
  | { kind: "blocked"; reason: string }
  | { kind: "unavailable" };

/** Where a notebook created from this scope and folder lands. My Drive and Education cannot hold one. */
export function notebookPlacement(scope: DriveScope, currentFolderId: string | null): NotebookPlacement {
  const kind = scopeKindOf(scope.id);
  const parentPageId = currentFolderId ?? scope.rootFolderId ?? null;
  if (kind === "lab") return { kind: "ready", workspaceType: "Lab", workspaceId: null, parentPageId };
  if (kind === "core") return { kind: "ready", workspaceType: "Core", workspaceId: null, parentPageId };
  if (kind === "project") return { kind: "ready", workspaceType: "Project", workspaceId: scope.id, parentPageId };
  if (kind === "projects-group") {
    const projectId = resolveWorkspaceId(scope.items, currentFolderId);
    if (!projectId) return { kind: "blocked", reason: "Open a project first" };
    const parentNode = scope.items.find((it) => it.id === currentFolderId);
    return {
      kind: "ready",
      workspaceType: "Project",
      workspaceId: projectId,
      parentPageId: parentNode?.parentFolderId === null ? null : currentFolderId,
    };
  }
  return { kind: "unavailable" };
}

async function postForm(url: string, fields: Record<string, string | null | undefined>): Promise<Response | null> {
  const body = new FormData();
  for (const [key, value] of Object.entries(fields)) if (value) body.set(key, value);
  return fetch(url, { method: "POST", body, credentials: "include" }).catch(() => null);
}

export function NewMenu({
  scope,
  actions,
  canManageAgreements,
  onUploadClick,
  uploading,
  onTemplate,
  currentFolderId,
  onOpen,
}: {
  scope: DriveScope;
  actions: ScopeActions;
  canManageAgreements: boolean;
  onUploadClick: () => void;
  uploading: boolean;
  onTemplate: () => void;
  currentFolderId: string | null;
  onOpen: (href: string) => void;
}) {
  const isLab = scope.id === "lab";
  const label = scope.id === "mine" ? "My Drive" : isLab ? "Lab" : scope.label;
  const toast = useToast();
  const isEducation = scopeKindOf(scope.id) === "education-group";
  const rootBlock = groupRootBlock(scope, currentFolderId);
  const docBlock = isEducation ? educationCreateBlock(scope.items, currentFolderId, "FreeForm") : rootBlock;
  const folderBlock = isEducation ? educationCreateBlock(scope.items, currentFolderId, "Folder") : rootBlock;
  const whiteboardBlock = docBlock ?? (isEducation ? "Courses can't hold whiteboards" : null);
  const notebook = notebookPlacement(scope, currentFolderId);
  const pptxInput = useRef<HTMLInputElement>(null);
  const [deckTemplatesOpen, setDeckTemplatesOpen] = useState(false);
  const templateProjectId = notebook.kind === "ready" && notebook.workspaceType === "Project" ? notebook.workspaceId : null;

  async function createSlidesFromTemplate(row: SlideTemplateRow) {
    setDeckTemplatesOpen(false);
    const id = await actions.createSlides(row.title);
    if (!id) return;
    const applied = await applyTemplateToDeck(id, row.id);
    if (!applied.ok) toast.error(applied.error);
    onOpen(pageOpenHref("Slides", id));
  }

  async function createSlidesFromPowerPoint(file: File) {
    const invalid = validatePptxFile(file);
    if (invalid) {
      toast.error(invalid);
      return;
    }
    const toastId = "slides-import";
    toast.info("Reading the PowerPoint file…", { id: toastId, duration: 0 });
    try {
      const plan = await parsePptxFile(file);
      const uploaded = await uploadImages(plan, (image) => uploadEditorImage(image), (done, total) =>
        toast.info(`Uploading images, ${done} of ${total}…`, { id: toastId, duration: 0 }),
      );
      const id = await actions.createSlides(file.name.replace(/\.pptx$/i, "").trim() || "Imported deck");
      if (!id) {
        toast.error("Couldn't create the slide deck.", { id: toastId });
        return;
      }
      if (!stashImport(id, { slides: uploaded.slides, skipped: uploaded.skipped })) {
        toast.error("The deck was created, but its slides were too large to carry over. Choose Import slides to add them.", { id: toastId });
      }
      onOpen(pageOpenHref("Slides", id));
    } catch (err) {
      toast.error(err instanceof PptxImportError ? err.message : uploadErrorMessage(err), { id: toastId });
    }
  }

  async function createNotebook() {
    if (notebook.kind !== "ready") return;
    const created = await sendJson<{ id: string }>(
      createNotebookRequest({
        title: "Untitled notebook",
        workspaceType: notebook.workspaceType,
        workspaceId: notebook.workspaceId,
        parentPageId: notebook.parentPageId,
      }),
    );
    if (created.ok && created.data) onOpen(pageOpenHref("Notebook", created.data.id));
    else toast.error(created.error ?? "Couldn't create the notebook");
  }

  async function createForm() {
    const placement = formPlacement(scope, currentFolderId);
    const created = await postForm("/api/forms", {
      intent: "create-form",
      name: "Untitled form",
      folderPageId: placement.folderPageId,
      workspaceType: placement.workspaceType,
      workspaceId: placement.workspaceId,
    });
    const json = (await created?.json().catch(() => null)) as { ok?: boolean; formId?: string; error?: string } | null | undefined;
    if (json?.ok && json.formId) onOpen(`/forms/edit/${json.formId}`);
    else toast.error(json?.error ?? "Couldn't create the form");
  }

  async function createAgreement() {
    const created = await postForm("/core/agreements", {
      intent: "create",
      name: "Untitled agreement",
      kind: "General",
      gateScope: "None",
      audience: "Manual",
      cadence: "Once",
      folderPageId: currentFolderId ?? scope.rootFolderId,
    });
    const id = created?.redirected ? new URL(created.url).pathname.match(/\/documents\/agreement\/([^/]+)$/)?.[1] : null;
    if (id) onOpen(`/documents/agreement/${id}`);
    else toast.error("Couldn't create the agreement");
  }

  async function createRubric() {
    const created = await postForm("/api/rubrics", {
      name: "Untitled rubric",
      folderPageId: currentFolderId ?? scope.rootFolderId,
    });
    const json = (await created?.json().catch(() => null)) as { rubricId?: string } | null | undefined;
    if (created?.ok && json?.rubricId) onOpen(`/hiring/rubrics/${json.rubricId}`);
    else toast.error("Couldn't create the rubric");
  }

  return (
    <>
    <input
      ref={pptxInput}
      type="file"
      accept={PPTX_ACCEPT}
      hidden
      aria-label="Choose a PowerPoint file"
      onChange={(e) => {
        const file = e.target.files?.[0];
        e.target.value = "";
        if (file) void createSlidesFromPowerPoint(file);
      }}
    />
    <NewDeckFromTemplate open={deckTemplatesOpen} projectId={templateProjectId} core={notebook.kind === "ready" && notebook.workspaceType === "Core"} onPick={(row) => void createSlidesFromTemplate(row)} onClose={() => setDeckTemplatesOpen(false)} />
    <Menu
      align="right"
      ariaLabel={`New in ${label}`}
      trigger={
        <Button data-testid={`drive-new-menu-${scope.id}`}>
          <Plus className="size-icon" aria-hidden /> New
          <ChevronDown className="size-icon-sm" aria-hidden />
        </Button>
      }
    >
      <Menu.Item
        icon={<FileText className="size-icon-sm" />}
        disabled={docBlock !== null}
        onSelect={() => void actions.createDoc()}
      >
        <CreateLabel testId={`drive-new-doc-${scope.id}`} blockedReason={docBlock}>
          New document
        </CreateLabel>
      </Menu.Item>
      <Menu.Item
        icon={<FolderOpen className="size-icon-sm" />}
        disabled={folderBlock !== null}
        onSelect={() => void actions.createFolder()}
      >
        <CreateLabel testId={`drive-new-folder-${scope.id}`} blockedReason={folderBlock}>
          New folder
        </CreateLabel>
      </Menu.Item>
      <Menu.Item
        icon={<Shapes className="size-icon-sm" />}
        disabled={whiteboardBlock !== null}
        onSelect={() => void actions.createWhiteboard()}
      >
        <CreateLabel testId={`drive-new-whiteboard-${scope.id}`} blockedReason={whiteboardBlock}>
          New whiteboard
        </CreateLabel>
      </Menu.Item>
      {isEducation ? (
        <Menu.Item icon={<Presentation className="size-icon-sm" />} disabled onSelect={() => {}}>
          <CreateLabel testId={`drive-new-slides-${scope.id}`} blockedReason={docBlock ?? "Courses can't hold slide decks"}>
            New slide deck
          </CreateLabel>
        </Menu.Item>
      ) : (
        <Menu.Sub label="New slide deck" icon={<Presentation className="size-icon-sm" />} disabled={docBlock !== null}>
          <Menu.Item onSelect={() => void actions.createSlides()}>
            <CreateLabel testId={`drive-new-slides-${scope.id}`} blockedReason={docBlock}>
              Blank deck
            </CreateLabel>
          </Menu.Item>
          <Menu.Item onSelect={() => setDeckTemplatesOpen(true)}>
            <CreateLabel testId={`drive-new-slides-template-${scope.id}`} blockedReason={docBlock}>
              From template
            </CreateLabel>
          </Menu.Item>
          <Menu.Item onSelect={() => pptxInput.current?.click()}>
            <CreateLabel testId={`drive-new-slides-pptx-${scope.id}`} blockedReason={docBlock}>
              From PowerPoint
            </CreateLabel>
          </Menu.Item>
        </Menu.Sub>
      )}
      {notebook.kind !== "unavailable" && (
        <Menu.Item
          icon={<NotebookPen className="size-icon-sm" />}
          disabled={notebook.kind === "blocked"}
          onSelect={() => void createNotebook()}
        >
          <CreateLabel
            testId={`drive-new-notebook-${scope.id}`}
            blockedReason={notebook.kind === "blocked" ? notebook.reason : null}
          >
            New notebook
          </CreateLabel>
        </Menu.Item>
      )}
      <Menu.Item icon={<ClipboardList className="size-icon-sm" />} disabled={rootBlock !== null} onSelect={() => void createForm()}>
        <CreateLabel testId="drive-new-form" blockedReason={rootBlock}>
          New form
        </CreateLabel>
      </Menu.Item>
      {scope.id === "core" && canManageAgreements && (
        <Menu.Item icon={<FileSignature className="size-icon-sm" />} onSelect={() => void createAgreement()}>
          <span data-testid="drive-new-agreement">New agreement</span>
        </Menu.Item>
      )}
      {scope.id === "core" && canManageAgreements && (
        <Menu.Item icon={<ClipboardList className="size-icon-sm" />} onSelect={() => void createRubric()}>
          <span data-testid="drive-new-rubric">New rubric</span>
        </Menu.Item>
      )}
      {scope.id !== "mine" && (
        <>
          <Menu.Separator />
          <Menu.Item icon={<LayoutTemplate className="size-icon-sm" />} disabled={rootBlock !== null} onSelect={onTemplate}>
            <CreateLabel testId="drive-new-template" blockedReason={rootBlock}>
              From template…
            </CreateLabel>
          </Menu.Item>
        </>
      )}
      <Menu.Separator />
      <Menu.Item icon={<Upload className="size-icon-sm" />} disabled={uploading || rootBlock !== null} onSelect={onUploadClick}>
        <CreateLabel testId={`drive-new-upload-${scope.id}`} blockedReason={rootBlock}>
          {uploading ? "Uploading…" : "Upload files"}
        </CreateLabel>
      </Menu.Item>
    </Menu>
    </>
  );
}

// ── Hub shell ─────────────────────────────────────────────────────────────────
