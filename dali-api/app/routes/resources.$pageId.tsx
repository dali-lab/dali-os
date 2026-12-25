import { quoted } from "~/lib/confirm-copy";
import { SaveStatus } from "~/components/ui/SaveStatus";
import { useEffect, useRef, useState, type CSSProperties } from "react";
import { redirect, useFetcher, useLoaderData } from "react-router";
import { Cloud, Eye, EyeOff, Trash2, Upload } from "lucide-react";
import type { Route } from "./+types/resources.$pageId";
import {
  DocEditor,
  type DocEditorInstance,
  type DocSyncState,
} from "~/components/doc";
import { prisma } from "~/lib/db.server";
import { resourcesRoomName } from "~/collab/roomName";
import {
  deleteResourcesPage,
  setResourcesPagePublished,
} from "~/resources/lib/resources-page.server";
import { getCollabToken } from "~/lib/collab-token.server";
import { isAiEnabled } from "~/lib/ai.server";
import { loadHubShell } from "~/resources/lib/resources.server";
import { extractHubDocIds, rewriteHubDocLinks } from "~/resources/lib/hub-doc-links";
import { HubDocLinkScope } from "~/components/resources/HubDocLinks";
import { PageRowControls, type PageRowControl } from "~/components/os-page";
import { PageBarMenuItems } from "~/components/shell/page-bar-slot";
import { useDialog } from "~/components/ui/dialog";
import { useToast } from "~/components/ui/toast";

export const meta: Route.MetaFunction = ({ data }) => [
  { title: `${data?.page.title ?? "Resources"} · DALI OS` },
];

export async function loader({ request, params }: Route.LoaderArgs) {
  const { viewer, page, canEdit } = await loadHubShell(request, params.pageId!);
  const content = await prisma.resourcesPage.findUnique({ where: { id: page.id }, select: { contentJson: true } });
  return {
    page: {
      id: page.id,
      title: page.title,
      published: page.publishedAt !== null,
      contentJson: content?.contentJson ?? null,
    },
    docIds: extractHubDocIds(content?.contentJson),
    canEdit,
    aiEnabled: isAiEnabled(),
    collabToken: canEdit ? await getCollabToken(request) : null,
    currentUserId: viewer.user.sub,
    userName: viewer.userName,
  };
}

export async function action({ request, params }: Route.ActionArgs) {
  const { viewer, page, canEdit } = await loadHubShell(request, params.pageId!);
  if (!canEdit) throw new Response("Forbidden", { status: 403 });
  const form = await request.formData();

  switch (form.get("intent")) {
    case "publish":
      await setResourcesPagePublished({
        actorId: viewer.user.sub,
        pageId: page.id,
        published: form.get("published") === "1",
        request,
      });
      return { ok: true };
    case "delete":
      await deleteResourcesPage({ actorId: viewer.user.sub, pageId: page.id, request });
      return redirect("/resources");
    default:
      throw new Response("Bad request", { status: 400 });
  }
}

export default function ResourcesPage() {
  const { page, docIds, canEdit, aiEnabled, collabToken, currentUserId, userName } =
    useLoaderData<typeof loader>();
  const fetcher = useFetcher<{ error?: string; ok?: boolean }>();
  const dialog = useDialog();
  const toast = useToast();
  const [sync, setSync] = useState<DocSyncState>("saved");
  const [editor, setEditor] = useState<DocEditorInstance | null>(null);
  const [preview, setPreview] = useState(false);
  // Blocks as they stood when Preview was pressed, read before the live editor unmounts.
  const [snapshot, setSnapshot] = useState<unknown[] | null>(null);

  const submit = (data: Record<string, string>) => fetcher.submit(data, { method: "post" });
  const handled = useRef<unknown>(null);
  useEffect(() => {
    if (fetcher.state !== "idle" || !fetcher.data || handled.current === fetcher.data) return;
    handled.current = fetcher.data;
    if (fetcher.data.ok) toast.success("Hub published. Changes now show to members as you edit.");
    else toast.error("Couldn't publish. Try again.");
  }, [fetcher.state, fetcher.data, toast]);
  const live = canEdit && !!collabToken;
  const editing = live && !preview;

  async function remove() {
    const ok = await dialog.confirm({
      title: `Delete ${quoted(page.title, "this hub")}?`,
      confirmLabel: "Delete",
      tone: "destructive",
    });
    if (ok) submit({ intent: "delete" });
  }

  const controls: PageRowControl[] = live
    ? [
        ...(preview
          ? []
          : [{ kind: "custom" as const, key: "sync", label: "Save status", icon: Cloud, render: () => <SaveStatus state={sync} className="px-2" /> }]),
        {
          key: "preview",
          label: preview ? "Back to editing" : "Preview",
          icon: preview ? EyeOff : Eye,
          pressed: preview,
          onClick: () => {
            if (!preview && editor) setSnapshot(editor.document as unknown[]);
            setPreview((on) => !on);
          },
        },
        ...(page.published
          ? []
          : [
              {
                key: "publish",
                label: "Publish",
                icon: Upload,
                primary: true,
                disabled: fetcher.state !== "idle",
                onClick: () => submit({ intent: "publish", published: "1" }),
              },
            ]),
      ]
    : [];

  // Clicking the empty space under the content puts the cursor on a fresh line
  // right after the last block (or the last line, if it's already empty).
  function focusEnd(e: React.MouseEvent) {
    if (!editing || !editor) return;
    if ((e.target as Element).closest(".bn-editor, button, a, input, textarea, [role=menu], [role=dialog]")) return;
    const blocks = editor.document;
    const last = blocks[blocks.length - 1];
    if (!last) return;
    const empty = last.type === "paragraph" && Array.isArray(last.content) && last.content.length === 0;
    if (empty) {
      editor.setTextCursorPosition(last, "end");
    } else {
      const [added] = editor.insertBlocks([{ type: "paragraph" }], last, "after");
      if (added) editor.setTextCursorPosition(added, "start");
    }
    editor.focus();
  }

  return (
    <div onClick={focusEnd} style={{ "--hub-delay": "200ms" } as CSSProperties} className={`hub-rise flex-1 ${editing ? "pb-[55vh]" : ""}`}>
      <PageRowControls controls={controls} />
      <PageBarMenuItems
        items={[
          canEdit && { group: "end", key: "delete", label: "Delete hub", icon: Trash2, destructive: true, safety: "asks", onSelect: () => void remove() },
        ]}
      />
      <HubDocLinkScope hubId={page.id} docIds={docIds} editing={editing}>
      {editing ? (
        <DocEditor
          key={page.id}
          features="resource"
          aiEnabled={aiEnabled}
          collab={{
            documentName: resourcesRoomName(page.id),
            token: collabToken,
            userName,
            userId: currentUserId,
          }}
          onSyncStateChange={setSync}
          onEditorReady={setEditor}
          placeholder="Press '/' for blocks"
          className="min-h-[70vh]"
        />
      ) : (
        <DocEditor
          key={`${page.id}-read`}
          features="resource"
          editable={false}
          className="min-h-[70vh] [&_.bn-editor]:!px-0"
          initialContent={rewriteHubDocLinks((preview && snapshot) || page.contentJson || [], page.id, new Set(docIds)) as never}
        />
      )}
      </HubDocLinkScope>
    </div>
  );
}
