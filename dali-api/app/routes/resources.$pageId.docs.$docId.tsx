import { useState } from "react";
import { Link, redirect, useLoaderData, useNavigate, useRevalidator } from "react-router";
import { ChevronRight, Pencil, Share2 } from "lucide-react";
import { PageIcon } from "~/components/PageIcon";
import type { Route } from "./+types/resources.$pageId.docs.$docId";
import { DocEditor } from "~/components/doc";
import { HubDocLinkScope } from "~/components/resources/HubDocLinks";
import { ShareDialog } from "~/components/sharing/ShareDialog";
import { PageRowControls, type PageRowControl } from "~/components/os-page";
import { Button } from "~/components/ui/Button";
import { EmptyState } from "~/components/ui/empty-state/EmptyState";
import { useToast } from "~/components/ui/toast";
import { pageDocName } from "~/collab/roomName";
import { readDocAsBlocks } from "~/collab/read";
import { prisma } from "~/lib/db.server";
import { canManageSharing } from "~/lib/page-share-access.server";
import { PAGE_ACCESS_SELECT, getPageAccessBulk, resolvePageGeneralAccess } from "~/lib/pageAccess.server";
import { loadHubShell } from "~/resources/lib/resources.server";
import { extractHubDocIds, hubDocPath, isBlankDoc, rewriteHubDocLinks } from "~/resources/lib/hub-doc-links";

const MORE_LIMIT = 5;
const MEMBER_AUDIENCES = new Set(["LabMembers", "SignedIn", "Public"]);
const SCOPE_LABEL: Record<string, string> = {
  Core: "Core",
  Project: "its project team",
  EducationOffering: "its class",
  Member: "its owner",
};

export const handle = {
  breadcrumbTrail: (data: unknown) => {
    const d = data as { hub?: { id: string; title: string }; doc?: { title: string } | null } | undefined;
    if (!d?.hub) return null;
    return [
      { label: "Resources", to: "/resources" },
      { label: d.hub.title, to: `/resources/${d.hub.id}` },
      { label: d.doc?.title ?? "Not available" },
    ];
  },
};

export const meta: Route.MetaFunction = ({ data }) => [
  { title: `${data?.doc?.title ?? "Not available"} · DALI OS` },
];

export async function loader({ request, params }: Route.LoaderArgs) {
  const { viewer, page: hub, canEdit: canEditHub } = await loadHubShell(request, params.pageId!);
  const docId = params.docId!;
  const content = await prisma.resourcesPage.findUnique({ where: { id: hub.id }, select: { contentJson: true } });
  const docIds = extractHubDocIds(content?.contentJson);
  if (!docIds.includes(docId)) throw redirect(`/documents/${docId}`);

  const rows = await prisma.page.findMany({
    where: { id: { in: docIds } },
    select: { ...PAGE_ACCESS_SELECT, title: true, iconEmoji: true, updatedAt: true, contentDocId: true },
  });
  const access = await getPageAccessBulk(viewer.user.sub, rows, request, { includeArchived: true });
  const visible = (row: (typeof rows)[number]) => access.get(row.id)?.canView === true;

  const more = docIds
    .filter((id) => id !== docId)
    .map((id) => rows.find((r) => r.id === id))
    .filter((r): r is (typeof rows)[number] => !!r && r.archivedAt === null && visible(r))
    .slice(0, MORE_LIMIT)
    .map((r) => ({ id: r.id, title: r.title, iconEmoji: r.iconEmoji }));

  const base = { hub: { id: hub.id, title: hub.title }, canEditHub, docIds, more };
  const row = rows.find((r) => r.id === docId);
  const rowAccess = row ? access.get(row.id) : undefined;
  const trashed = row?.archivedAt != null;
  const hidden = { ...base, state: "hidden" as const, doc: null, blocks: [], canEditDoc: false, banner: null };
  if (!row || !rowAccess?.canView) return hidden;
  if (trashed && !rowAccess.canEdit) return hidden;

  const doc = { id: row.id, title: row.title, updatedAt: row.updatedAt.toISOString() };
  if (trashed) return { ...base, state: "trash" as const, doc, blocks: [], canEditDoc: false, banner: null };

  const blocks = await readDocAsBlocks(row.contentDocId ?? pageDocName(row.id));
  const general = canEditHub ? await resolvePageGeneralAccess(row) : null;
  const banner =
    general && !MEMBER_AUDIENCES.has(general.linkAccess)
      ? {
          scope: SCOPE_LABEL[row.workspaceType] ?? "specific people",
          canShare: await canManageSharing(
            { id: row.id, workspaceType: row.workspaceType as never, workspaceId: row.workspaceId, createdById: row.createdById },
            viewer.user.sub,
          ),
          workspaceType: row.workspaceType,
        }
      : null;
  return {
    ...base,
    state: isBlankDoc(blocks) ? ("empty" as const) : ("ready" as const),
    doc,
    blocks,
    canEditDoc: rowAccess.canEdit,
    banner,
  };
}

const dateLabel = (iso: string) => new Date(iso).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" });

function MembersBanner({ doc, banner }: { doc: { id: string; title: string }; banner: { scope: string; canShare: boolean; workspaceType: string } }) {
  const [open, setOpen] = useState(false);
  const revalidator = useRevalidator();
  return (
    <div role="status" className="flex flex-wrap items-center justify-between gap-3 rounded-os-card border border-border bg-muted px-4 py-3">
      <p className="text-sm text-foreground">
        Members can't open this doc. It's shared with {banner.scope} only.
      </p>
      {banner.canShare && (
        <>
          <Button size="sm" onClick={() => setOpen(true)}>
            <Share2 className="h-3.5 w-3.5" aria-hidden /> Share
          </Button>
          <ShareDialog
            page={{ id: doc.id, title: doc.title, workspaceType: banner.workspaceType as never }}
            open={open}
            onClose={() => setOpen(false)}
            onChanged={() => void revalidator.revalidate()}
          />
        </>
      )}
    </div>
  );
}

function TrashState({ docId }: { docId: string }) {
  const toast = useToast();
  const revalidator = useRevalidator();
  const [busy, setBusy] = useState(false);
  async function restore() {
    setBusy(true);
    try {
      const fd = new FormData();
      fd.set("intent", "restore");
      fd.set("type", "doc");
      fd.set("id", docId);
      const res = await fetch("/api/drive/trash", { method: "POST", body: fd, credentials: "include" });
      if (!res.ok) throw new Error("restore failed");
      await revalidator.revalidate();
    } catch {
      toast.error("Couldn't restore this doc");
    } finally {
      setBusy(false);
    }
  }
  return (
    <EmptyState
      art="default"
      title="This doc is in the trash"
      actions={
        <Button size="sm" onClick={() => void restore()} disabled={busy}>
          {busy ? "Restoring…" : "Restore"}
        </Button>
      }
    >
      Restore it to read it here again.
    </EmptyState>
  );
}

export default function ResourcesHubDoc() {
  const { hub, docIds, state, doc, blocks, canEditDoc, banner, more } = useLoaderData<typeof loader>();
  const navigate = useNavigate();
  const controls: PageRowControl[] =
    canEditDoc && doc
      ? [{ key: "edit-in-drive", label: "Edit in Drive", icon: Pencil, onClick: () => void navigate(`/documents/${doc.id}`) }]
      : [];

  return (
    <div className="hub-rise flex-1">
      <PageRowControls controls={controls} />
      {banner && doc && <MembersBanner doc={doc} banner={banner} />}
      {state === "hidden" && (
        <EmptyState art="door" title="This doc isn't available">
          It may have been removed, or it isn't shared with you.
        </EmptyState>
      )}
      {state === "trash" && doc && (
        <>
          <h2 className="font-heading text-2xl font-semibold text-foreground">{doc.title}</h2>
          <TrashState docId={doc.id} />
        </>
      )}
      {(state === "ready" || state === "empty") && doc && (
        <>
          <div className="flex flex-col gap-1 pb-4 pt-2">
            <h2 className="font-heading text-2xl font-semibold text-foreground [overflow-wrap:anywhere]">{doc.title}</h2>
            <p className="text-sm text-os-muted">Updated {dateLabel(doc.updatedAt)}</p>
          </div>
          {state === "empty" ? (
            <EmptyState
              art="template-copy"
              title="Nothing written yet"
              actions={
                canEditDoc ? (
                  <Button size="sm" onClick={() => void navigate(`/documents/${doc.id}`)}>
                    Write it in Drive
                  </Button>
                ) : undefined
              }
            >
              This doc is blank for now.
            </EmptyState>
          ) : (
            <HubDocLinkScope hubId={hub.id} docIds={docIds}>
              <DocEditor
                key={doc.id}
                features="resource"
                editable={false}
                className="min-h-[40vh] [&_.bn-editor]:!px-0"
                initialContent={rewriteHubDocLinks(blocks, hub.id, new Set(docIds)) as never}
              />
            </HubDocLinkScope>
          )}
        </>
      )}
      {more.length > 0 && (
        <nav aria-label={`More in ${hub.title}`} className="mt-12 flex flex-col gap-3 border-t border-border pt-6">
          <h2 className="text-sm font-semibold text-os-muted">More in {hub.title}</h2>
          <ul className="grid gap-2 sm:grid-cols-2">
            {more.map((m) => (
              <li key={m.id} className="min-w-0">
                <Link
                  to={hubDocPath(hub.id, m.id)}
                  className="flex h-11 items-center gap-2.5 rounded-os-item bg-os-card px-3 text-sm font-semibold text-foreground transition-colors hover:bg-os-card-hover"
                >
                  <PageIcon iconEmoji={m.iconEmoji} />
                  <span className="min-w-0 flex-1 truncate">{m.title}</span>
                  <ChevronRight className="h-4 w-4 shrink-0 text-os-muted" aria-hidden />
                </Link>
              </li>
            ))}
          </ul>
        </nav>
      )}
    </div>
  );
}
