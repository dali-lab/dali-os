import { LISTS } from "~/lib/page-trails";
import { useEffect, useState } from "react";
import { Pencil } from "lucide-react";
import { Outlet, useFetcher, useLoaderData, useParams } from "react-router";
import type { Route } from "./+types/resources-layout";
import { uploadEditorImage } from "~/components/doc";
import { PageRowControlsScope, PageTabRow } from "~/components/os-page";
import { PageBarMenuItems } from "~/components/shell/page-bar-slot";
import { isPatternCover } from "~/components/cover/CoverPattern";
import { HubHeader } from "~/components/resources/HubHeader";
import { HubCoverStudio, hubDescription, hubDomainSelectOptions } from "~/components/resources/HubCoverStudio";
import { updateResourcesPageBanner } from "~/resources/lib/resources-page.server";
import { LAB_WIDE_HUB, checkHubMove, hubDomainOptions, loadHubShell } from "~/resources/lib/resources.server";
import { HUB_EXISTS } from "~/resources/lib/hubs";

async function domainChoices(userId: string, core: boolean, current: string) {
  const options = (await hubDomainOptions(userId, core)).map((d) => (d.id === current ? { ...d, taken: false } : d));
  return options.some((d) => d.id === current) ? options : null;
}

export const handle = {
  breadcrumbTrail: (data: unknown) => [
    LISTS.resources,
    { label: (data as { hub?: { title?: string } }).hub?.title || "Hub" },
  ],
};

export async function loader({ request, params }: Route.LoaderArgs) {
  const { viewer, page, canEdit } = await loadHubShell(request, params.pageId!);
  const domainId = page.domainId ?? LAB_WIDE_HUB;
  return {
    hub: {
      id: page.id,
      title: page.title,
      description: page.description,
      coverUrl: page.coverUrl,
      published: page.publishedAt !== null,
      domainId,
    },
    canEdit,
    domains: canEdit ? await domainChoices(viewer.user.sub, viewer.core, domainId) : null,
  };
}

const UPLOAD_PREFIX = "/api/upload/raw?key=uploads%2F";

export async function action({ request, params }: Route.ActionArgs) {
  const { viewer, page, canEdit } = await loadHubShell(request, params.pageId!);
  if (!canEdit) throw new Response("Forbidden", { status: 403 });
  const form = await request.formData();
  if (form.get("intent") !== "banner") throw new Response("Bad request", { status: 400 });
  const title = String(form.get("title") ?? "").replace(/\s+/g, " ").trim().slice(0, 120);
  const url = String(form.get("url") ?? "");
  if (!title) return Response.json({ error: "Title is required" }, { status: 400 });
  if (url && !isPatternCover(url) && !url.startsWith(UPLOAD_PREFIX)) {
    return Response.json({ error: "Invalid image" }, { status: 400 });
  }
  const current = page.domainId ?? LAB_WIDE_HUB;
  const target = String(form.get("domainId") ?? "") || current;
  let move: { domainId: string | null } | null = null;
  if (target !== current) {
    const checked = await checkHubMove(viewer.user.sub, viewer.core, target);
    if ("error" in checked) return Response.json({ error: checked.error }, { status: checked.status });
    move = checked;
  }
  try {
    await updateResourcesPageBanner({
      actorId: viewer.user.sub,
      pageId: page.id,
      title,
      description: hubDescription(form.get("description")) || null,
      coverUrl: url || null,
      ...move,
      request,
    });
  } catch (e) {
    if ((e as { code?: string }).code === "P2002") return Response.json({ error: HUB_EXISTS }, { status: 409 });
    throw e;
  }
  return { ok: true };
}

export default function ResourcesLayout() {
  const { hub, canEdit, domains } = useLoaderData<typeof loader>();
  const fetcher = useFetcher<{ error?: string; ok?: boolean }>();
  const { docId } = useParams();
  const [editing, setEditing] = useState(false);
  const [staleResult, setStaleResult] = useState<unknown>(null);
  useEffect(() => {
    if (fetcher.state === "idle" && fetcher.data?.ok) setEditing(false);
  }, [fetcher.state, fetcher.data]);

  return (
    <PageRowControlsScope>
      <PageBarMenuItems
        items={[
          canEdit && {
            group: "contents",
            key: "hub-details",
            label: "Edit hub details",
            icon: Pencil,
            onSelect: () => {
              setStaleResult(fetcher.data);
              setEditing(true);
            },
          },
        ]}
      />
      <div className="flex min-h-dvh flex-col gap-4">
        <HubHeader
          title={hub.title}
          description={hub.description}
          coverUrl={hub.coverUrl}
          published={hub.published || (canEdit && !docId)}
        />
        <PageTabRow label="Hub" tabs={[]} />
        <Outlet />
        {editing && (
          <HubCoverStudio
            busy={fetcher.state !== "idle"}
            heading="Edit hub details"
            submitLabel="Save"
            initialTitle={hub.title}
            initialDescription={hub.description ?? ""}
            initialCover={hub.coverUrl}
            uploadImage={uploadEditorImage}
            domainOptions={domains ? hubDomainSelectOptions(domains) : undefined}
            initialDomainId={hub.domainId}
            serverError={fetcher.data === staleResult ? null : (fetcher.data?.error ?? null)}
            onClose={() => setEditing(false)}
            onSubmit={({ title, description, cover, domainId }) => {
              if (!title.trim()) return;
              fetcher.submit({ intent: "banner", title, description, url: cover, ...(domainId ? { domainId } : null) }, { method: "post" });
            }}
          />
        )}
      </div>
    </PageRowControlsScope>
  );
}
