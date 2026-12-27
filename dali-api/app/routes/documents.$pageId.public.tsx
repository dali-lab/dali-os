import { useLoaderData } from "react-router";
import type { Route } from "./+types/documents.$pageId.public";
import { getFrontendUrl } from "~/lib/app-env";
import { linkPreviewTags } from "~/lib/preview-image/link-preview-tags";
import { previewDescription } from "~/drive/lib/note-preview";
import { notePreviewVersion } from "~/drive/lib/note-preview-image.server";
import { loadPublicNote } from "~/drive/lib/public-note.server";
import { cn } from "~/lib/cn";
import { DOC_CARD_WIDTH, DOC_TITLE_CLASS } from "~/components/doc/page-card";
import { DocEditor } from "~/components/doc";
import { PageCover } from "~/components/doc-chrome/PageCover";
import { PageIconPicker } from "~/components/doc-chrome/PageIconPicker";
import { useOsShellRoot } from "~/lib/os-shell";

export const handle = {
  breadcrumbTrail: (data: unknown) => [
    { label: "Drive", to: "/drive" },
    { label: (data as { title?: string }).title || "Shared document" },
  ],
};

export const meta: Route.MetaFunction = ({ data }) => {
  if (!data) return [{ title: "Shared document · DALI OS" }];
  const { title, description, url, imageUrl } = data.share;
  return linkPreviewTags({
    title,
    pageTitle: `${title} · DALI OS`,
    description,
    type: "article",
    url,
    image: { url: imageUrl, alt: `Preview of ${title}` },
  });
};

// GET /documents/:pageId/public — the read-only render served to anyone with an
// "Anyone with the link" document, WITHOUT a DALI account. Sits outside the app
// shell layout (which requires auth); the shell's gate transparently routes an
// unauthenticated visitor of the canonical /documents/:pageId here when the doc
// is public, so the copied link stays the plain doc URL. Never opens a collab
// socket — the body is rendered from a server-side snapshot, so there is no
// write surface to gate.
export async function loader({ params }: Route.LoaderArgs) {
  const note = await loadPublicNote(params.pageId);
  // A 404 that reveals nothing about whether the page exists.
  if (!note) throw new Response("Not found", { status: 404 });

  const { page, preview } = note;
  const url = `${getFrontendUrl()}/documents/${page.id}`;
  return {
    title: page.title,
    iconEmoji: page.iconEmoji,
    coverImageUrl: page.coverImageUrl,
    typography: note.typography,
    blocks: note.blocks,
    updatedAt: page.updatedAt.toISOString(),
    share: {
      title: preview.title,
      description: previewDescription(note.blocks),
      url,
      imageUrl: `${url}/preview.png?v=${notePreviewVersion(preview)}`,
    },
  };
}

// Mirrors DocumentEditor's paper canvas (card, 54px gutter, cover, 4xl icon,
// os page title, per-page typography) so a shared link reads exactly like the
// document does in the app, minus the editing chrome.
export default function PublicDocument() {
  useOsShellRoot(true);
  const data = useLoaderData<typeof loader>();
  const typo = data.typography;
  return (
    <div className="os-shell doc-surface min-h-screen bg-background text-foreground">
      <div className="doc-canvas-outer flex justify-center pb-12 pt-4 bg-background">
        <div
          className={cn(
            "doc-canvas rounded-xl border border-border bg-card",
            "w-full",
            !typo.fullWidth && DOC_CARD_WIDTH,
            typo.font !== "default" && `doc-canvas--${typo.font}`,
            typo.smallText && "doc-canvas--small",
            typo.nestingGuides && "doc-canvas--guides",
          )}
        >
          {data.coverImageUrl && (
            <PageCover coverImageUrl={data.coverImageUrl} canEdit={false} onChange={() => {}} />
          )}
          <div className="px-4 pb-6 pt-12 sm:px-7">
            <div className="mb-1 pl-3 sm:pl-[54px]">
              <div className="flex items-start gap-3">
                {data.iconEmoji && (
                  <div className={cn(DOC_TITLE_CLASS, "flex h-[1lh] shrink-0 items-center")}>
                    <PageIconPicker iconEmoji={data.iconEmoji} canEdit={false} onChange={() => {}} />
                  </div>
                )}
                <h1 className={cn(DOC_TITLE_CLASS, "min-w-0 flex-1 select-text")}>
                  {data.title}
                </h1>
              </div>
            </div>
            <div className="mt-4">
              <DocEditor
                features="document"
                editable={false}
                localChecklistToggle
                initialContent={data.blocks}
                className="min-h-[70vh]"
              />
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
