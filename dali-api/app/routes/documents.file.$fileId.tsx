import { SectionHeading } from "~/components/SectionHeading";
import { useUserTimeZone } from "~/hooks/useUserTimeZone";
import { ItemMenu } from "~/components/drive/ItemMenu";
import { formatDateTime } from "~/lib/display";
import { Pill } from "~/components/ui/Pill";
import { Notice } from "~/components/ui/Notice";
import { useRef, useState } from "react";
import { useLoaderData, useRevalidator, useSearchParams } from "react-router";
import { Download, Upload } from "lucide-react";
import { PageBarShareButton } from "~/components/shell/PageBarShareButton";
import { ShareDialog } from "~/components/sharing/ShareDialog";
import { cn } from "~/lib/cn";
import { PAGE_BAR_ICON_ON_PHONE, PageBarMenuItems, PageBarPortal, PageBarTitle, pageBarTextButton } from "~/components/shell/page-bar-slot";
import type { Route } from "./+types/documents.file.$fileId";
import { prisma } from "~/lib/db.server";
import { requireLabViewer } from "~/lib/lab-viewer.server";
import { isCore } from "~/lib/roles";
import { canViewFile, canEditFile, canManageFileSharing } from "~/lib/fileAccess.server";
import { getDownloadUrl } from "~/lib/s3.server";
import { hydrateAuthors } from "~/lib/collabAuth.server";
import { useToast } from "~/components/ui/toast";
import { driveErrorFrom } from "~/components/drive/move-item";
import { formatBytes, uploadFileToS3 } from "~/lib/upload-client";
import { CommentsRail } from "~/components/collab/CommentsRail";
import { FilePreview } from "~/components/FilePreview";
import { inlineContentType } from "~/lib/file-type";
import { TagPicker } from "~/components/TagPicker";
import { ProjectIcon } from "~/components/ProjectIcon";
import { FolderIcon } from "~/components/FolderIcon";
import { driveFolderCrumbs } from "~/drive/lib/drive-crumbs.server";
import { driveRootCrumbs } from "~/drive/lib/drive-crumbs";
import { IconLink } from "~/components/ui/IconButton";

export const meta: Route.MetaFunction = ({ data }) => {
  const t = (data as { title?: string } | undefined)?.title;
  return [{ title: t ? `${t} · DALI OS` : "File · DALI OS" }];
};

// Not nested under /projects/:id in the URL (this route is a standalone
// /documents/file/:fileId sibling), so Breadcrumbs can't pick up the owning
// project from a parent route match — the "file" segment is dropped (see
// Breadcrumbs' DROPPED_SEGMENTS) and this expands the leaf into the real
// trail back to the project hub instead.
export const handle = {
  // Project files live under the shared /documents/file/* viewer, so the URL
  // prefix says "Documents" but their home is Projects — declare the full trail.
  breadcrumbTrail: (data: unknown) => {
    const d = data as
      | {
          projectId?: string
          projectName?: string
          projectIconEmoji?: string | null
          title?: string
          driveCrumbs?: {
            scope: string
            folders: { id: string; title: string; iconEmoji: string | null }[]
          } | null
        }
      | undefined;
    if (!d?.title) return null;
    // Lab files (no project) root at Drive, then walk the folder path.
    if (!d.projectId || !d.projectName) {
      const scope = d.driveCrumbs?.scope ?? "lab";
      return [
        ...driveRootCrumbs(scope),
        ...(d.driveCrumbs?.folders ?? []).map((f) => ({
          label: f.title || "Untitled folder",
          to: `/drive?scope=${scope}&folder=${f.id}`,
          icon: <FolderIcon iconEmoji={f.iconEmoji} />,
        })),
        { label: d.title },
      ];
    }
    return [
      { label: "Projects", to: "/projects" },
      {
        label: d.projectName,
        to: `/projects/${d.projectId}`,
        icon: <ProjectIcon iconEmoji={d.projectIconEmoji} />,
      },
      // Keep the file's folder ancestry within the project (hub ▸ Folder ▸ …
      // ▸ file); folders deep-link into the Drive folder view, not the doc viewer.
      ...(d.driveCrumbs?.folders ?? []).map((f) => ({
        label: f.title || "Untitled folder",
        to: `/drive?scope=projects&folder=${f.id}`,
        icon: <FolderIcon iconEmoji={f.iconEmoji} />,
      })),
      { label: d.title },
    ];
  },
};

export async function loader({ request, params }: Route.LoaderArgs) {
  const { auth } = await requireLabViewer(request);

  const file = await prisma.projectFile.findUnique({
    where: { id: params.fileId },
    select: {
      id: true,
      title: true,
      projectId: true,
      project: { select: { name: true, iconEmoji: true } },
      workspaceType: true,
      workspaceId: true,
      folderPageId: true,
      linkAccess: true,
      linkPermission: true,
      currentVersionId: true,
      archivedAt: true,
      tags: { select: { tag: { select: { id: true, label: true, slug: true, color: true } } } },
      versions: {
        orderBy: { createdAt: "desc" },
        select: {
          id: true,
          fileName: true,
          sizeBytes: true,
          uploadedById: true,
          createdAt: true,
          s3Key: true,
          contentType: true,
        },
      },
    },
  });
  if (!file || file.archivedAt !== null) {
    throw new Response("Not found", { status: 404 });
  }

  // View gate: My Drive files are owner-only and scoped-folder (e.g. Core) files
  // follow their folder's access. Communal files stay open (404, not 403, so we
  // don't reveal that a private/Core file exists).
  if (!(await canViewFile(auth.user.sub, file, request))) {
    throw new Response("Not found", { status: 404 });
  }

  // Edit (upload new version + comment) follows the file's scope: My Drive =
  // owner, Core/scoped = folder edit access, project = members/Core, lab = any
  // lab member. The curated tag list stays Core-managed, matching /api/doctags.
  const canEdit = await canEditFile(auth.user.sub, file, request);
  const canManageTags = await isCore(auth.user.sub);
  const canShare = await canManageFileSharing(auth.user.sub, file, request);

  const uploaderNames = await hydrateAuthors(file.versions.map((v) => v.uploadedById));
  const nameById = new Map(uploaderNames.map((u) => [u.id, u.name]));

  const versions = await Promise.all(
    // Newest first, so the oldest upload is V1.
    file.versions.map(async (v, i) => ({
      id: v.id,
      label: `V${file.versions.length - i}`,
      fileName: v.fileName,
      sizeBytes: v.sizeBytes,
      uploadedBy: nameById.get(v.uploadedById) ?? "Unknown",
      createdAt: v.createdAt.toISOString(),
      isCurrent: v.id === file.currentVersionId,
      contentType: v.contentType,
      downloadUrl: `/api/files/${file.id}/download?version=${v.id}`,
      // Inline-preview URL: forces the known content type + inline disposition
      // so the browser renders it even when the S3 object's stored Content-Type
      // is wrong or missing (e.g. generated PDFs served as octet-stream).
      previewUrl: await getDownloadUrl(v.s3Key, {
        contentType: inlineContentType(v.fileName, v.contentType),
        inline: true,
      }),
    })),
  );

  const allTags = await prisma.docTag.findMany({
    where: { archivedAt: null },
    orderBy: { label: "asc" },
    select: { id: true, label: true, slug: true, color: true },
  });

  // Lab files live in the Drive tree — resolve folder ancestry for the crumb.
  // Resolve folder ancestry for both Lab files (rooted at Drive) and project
  // files (rooted at the project hub) so the breadcrumb shows the full path.
  const driveCrumbs = await driveFolderCrumbs(file.folderPageId, auth.user.sub, request);

  return {
    fileId: file.id,
    driveCrumbs,
    projectId: file.projectId ?? null,
    workspaceType: file.projectId ? "Project" : (file.workspaceType ?? "Lab"),
    workspaceId: file.projectId ?? file.workspaceId,
    projectName: file.project?.name ?? null,
    projectIconEmoji: file.project?.iconEmoji ?? null,
    title: file.title,
    tags: file.tags.map((t) => t.tag).sort((a, b) => a.label.localeCompare(b.label)),
    allTags,
    versions,
    canEdit,
    canShare,
    canManageTags,
    currentUserId: auth.user.sub,
  };
}

export default function FilePage() {
  const tz = useUserTimeZone();
  const {
    fileId,
    projectId,
    workspaceType,
    workspaceId,
    title,
    tags,
    allTags,
    versions,
    canEdit,
    canShare,
    canManageTags,
    currentUserId,
  } = useLoaderData<typeof loader>();

  const revalidator = useRevalidator();
  const [fileSearchParams] = useSearchParams();
  const focusCommentId = fileSearchParams.get("comment") ?? undefined;
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [uploading, setUploading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [shareOpen, setShareOpen] = useState(false);

  const toast = useToast();
  const [pickedVersionId, setPickedVersionId] = useState<string | null>(null);
  const selected =
    versions.find((v) => v.id === pickedVersionId) ?? versions.find((v) => v.isCurrent) ?? versions[0] ?? null;

  async function onPick(e: React.ChangeEvent<HTMLInputElement>) {
    const picked = e.target.files?.[0];
    e.target.value = "";
    if (!picked) return;
    setUploading(true);
    setError(null);
    try {
      const prefix = projectId ? `project-files/${projectId}` : "lab-files";
      const meta = await uploadFileToS3(picked, prefix);
      const res = await fetch(`/api/files/${fileId}`, {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ intent: "version", ...meta }),
      });
      if (!res.ok) {
        const b = (await res.json().catch(() => ({}))) as { error?: string };
        throw new Error(b.error ?? "Failed to upload new version");
      }
      setPickedVersionId(null);
      revalidator.revalidate();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Upload failed");
    } finally {
      setUploading(false);
    }
  }

  async function rename(next: string) {
    const res = await fetch(`/api/files/${fileId}`, {
      method: "POST",
      credentials: "include",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ intent: "rename", title: next }),
    }).catch(() => null);
    if (!res?.ok) {
      toast.error((res && (await driveErrorFrom(res))) ?? "Couldn't rename. Try again.");
      return;
    }
    revalidator.revalidate();
  }

  return (
    <div className="flex flex-col gap-4">
      <PageBarTitle title={title} onRename={canEdit ? rename : undefined} />
      {selected && (
        <PageBarPortal slot="status">
          <span className="whitespace-nowrap text-sm text-os-muted max-md:hidden">
            {uploading ? "Uploading…" : `${selected.label}, ${formatBytes(selected.sizeBytes)}`}
          </span>
        </PageBarPortal>
      )}
      {(selected || canShare) && (
        <PageBarPortal slot="actions">
          {canShare && <PageBarShareButton onClick={() => setShareOpen(true)} />}
          {selected && (
            <a href={selected.downloadUrl} className={cn(pageBarTextButton(), PAGE_BAR_ICON_ON_PHONE)}>
              <Download className="size-icon" aria-hidden />
              <span className="max-md:sr-only">Download</span>
            </a>
          )}
        </PageBarPortal>
      )}
      <ItemMenu item={{ id: fileId, title, type: "file", workspaceType, workspaceId }} noun="file" canManage={canEdit} />
      {canShare && (
        <ShareDialog
          target={{ kind: "file", id: fileId, title }}
          open={shareOpen}
          onClose={() => setShareOpen(false)}
        />
      )}
      {canEdit && (
        <>
          <input ref={fileInputRef} type="file" className="hidden" onChange={onPick} />
          <PageBarMenuItems
            items={[
              {
                group: "contents",
                key: "upload-version",
                label: "Upload new version",
                icon: Upload,
                disabled: uploading,
                onSelect: () => fileInputRef.current?.click(),
              },
            ]}
          />
        </>
      )}
      <div className="grid grid-cols-1 lg:grid-cols-[1fr_320px] gap-6">
        <div className="min-w-0">
          <div className="mb-6 empty:hidden">
            <TagPicker
              targetType="file"
              targetId={fileId}
              applied={tags}
              allTags={allTags}
              canEdit={canManageTags}
              canCreate={canManageTags}
            />
          </div>

          {selected && (
            <div>
              <FilePreview
                previewUrl={selected.previewUrl}
                downloadUrl={selected.downloadUrl}
                contentType={selected.contentType}
                fileName={selected.fileName}
                reloadKey={selected.id}
              />
            </div>
          )}

          <SectionHeading title="Version history" className="mb-2 mt-6" />

          {error && (
            <Notice tone="danger" className="mb-2">
              {error}
            </Notice>
          )}

          <ul className="flex flex-col divide-y divide-border overflow-hidden rounded-os-card border border-border bg-card">
            {versions.map((v) => (
              <li
                key={v.id}
                role="button"
                tabIndex={0}
                aria-pressed={v.id === selected?.id}
                onClick={() => setPickedVersionId(v.id)}
                onKeyDown={(e) => {
                  if (e.target !== e.currentTarget) return;
                  if (e.key === "Enter" || e.key === " ") {
                    e.preventDefault();
                    setPickedVersionId(v.id);
                  }
                }}
                className={`flex items-center justify-between gap-3 px-3 py-2.5 text-sm cursor-pointer focus:outline-none focus-visible:ring-2 focus-visible:ring-ring ${
                  v.id === selected?.id ? "bg-os-accent-ink/10" : "hover:bg-muted/40"
                }`}
              >
                <div className="min-w-0">
                  <span className="flex flex-wrap items-center gap-2">
                    <Pill>{v.label}</Pill>
                    <span className="min-w-0 truncate text-foreground">{v.fileName}</span>
                    {v.isCurrent && <Pill>Current</Pill>}
                  </span>
                  <div className="text-xs text-muted-foreground">
                    {formatBytes(v.sizeBytes)} · {v.uploadedBy} ·{" "}
                    {formatDateTime(v.createdAt, tz)}
                  </div>
                </div>
                <IconLink
                  label="Download"
                  icon={Download}
                  className="border border-border"
                  href={v.downloadUrl}
                  onClick={(e) => e.stopPropagation()}
                />
              </li>
            ))}
          </ul>
        </div>

        <aside className="lg:border-l lg:border-border lg:pl-6">
          <CommentsRail
            targetType="file"
            targetId={fileId}
            currentUserId={currentUserId}
            canComment={canEdit}
            focusCommentId={focusCommentId}
            versionLabels={Object.fromEntries(versions.map((v) => [v.id, v.label]))}
            versionId={selected?.id ?? null}
          />
        </aside>
      </div>
    </div>
  );
}

