import { useEffect, useState } from "react";
import { Outlet, useFetcher, useLoaderData } from "react-router";
import type { Route } from "./+types/resources-layout";
import { uploadEditorImage } from "~/components/doc";
import { PageRowControlsScope, PageTabRow } from "~/components/os-page";
import { isPatternCover } from "~/components/cover/CoverPattern";
import { HubHeader } from "~/components/resources/HubHeader";
import { HubCoverStudio, hubDescription } from "~/components/resources/HubCoverStudio";
import { updateResourcesPageBanner } from "~/resources/lib/resources-page.server";
import { LAB_WIDE_LABEL, loadHubShell } from "~/resources/lib/resources.server";

export async function loader({ request, params }: Route.LoaderArgs) {
  const { page, canEdit } = await loadHubShell(request, params.pageId!);
  return {
    hub: {
      id: page.id,
      title: page.title,
      description: page.description,
      coverUrl: page.coverUrl,
      published: page.publishedAt !== null,
      domainName: page.domain?.displayName ?? LAB_WIDE_LABEL,
    },
    canEdit,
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
  await updateResourcesPageBanner({
    actorId: viewer.user.sub,
    pageId: page.id,
    title,
    description: hubDescription(form.get("description")) || null,
    coverUrl: url || null,
    request,
  });
  return { ok: true };
}

export default function ResourcesLayout() {
  const { hub, canEdit } = useLoaderData<typeof loader>();
  const fetcher = useFetcher<{ error?: string; ok?: boolean }>();
  const [editing, setEditing] = useState(false);
  const [staleResult, setStaleResult] = useState<unknown>(null);
  useEffect(() => {
    if (fetcher.state === "idle" && fetcher.data?.ok) setEditing(false);
  }, [fetcher.state, fetcher.data]);

  return (
    <PageRowControlsScope>
      <div className="flex min-h-dvh flex-col gap-4">
        <HubHeader
          title={hub.title}
          description={hub.description}
          domainName={hub.domainName}
          coverUrl={hub.coverUrl}
          published={hub.published}
        />
        <PageTabRow
          label="Hub"
          tabs={[]}
          onSettings={
            canEdit
              ? () => {
                  setStaleResult(fetcher.data);
                  setEditing(true);
                }
              : undefined
          }
          settingsLabel="Edit hub details"
          settingsActive={editing}
        />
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
            serverError={fetcher.data === staleResult ? null : (fetcher.data?.error ?? null)}
            onClose={() => setEditing(false)}
            onSubmit={({ title, description, cover }) => {
              if (!title.trim()) return;
              fetcher.submit({ intent: "banner", title, description, url: cover }, { method: "post" });
            }}
          />
        )}
      </div>
    </PageRowControlsScope>
  );
}
