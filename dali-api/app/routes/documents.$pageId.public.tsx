import { useLoaderData } from "react-router";
import type { Route } from "./+types/documents.$pageId.public";
import { getFrontendUrl } from "~/lib/app-env";
import { NOTE_PREVIEW_HEIGHT, NOTE_PREVIEW_WIDTH, previewDescription } from "~/drive/lib/note-preview";
import { notePreviewVersion } from "~/drive/lib/note-preview-image.server";
import { loadPublicNote } from "~/drive/lib/public-note.server";
import { cn } from "~/lib/cn";
import { DocEditor } from "~/components/doc";
import { PageCover } from "~/components/doc-chrome/PageCover";
import { PageIconPicker } from "~/components/doc-chrome/PageIconPicker";
import { useOsChrome } from "~/components/os-chrome";
import { useOsShellRoot } from "~/lib/os-shell";

export const meta: Route.MetaFunction = ({ data }) => {
  if (!data) return [{ title: "Shared document · DALI OS" }];
  const { title, description, url, imageUrl } = data.share;
  return [
    { title: `${title} · DALI OS` },
    ...(description
      ? [
          { name: "description", content: description },
          { property: "og:description", content: description },
        ]
      : []),
    { property: "og:site_name", content: "DALI OS" },
    { property: "og:title", content: title },
    { property: "og:type", content: "article" },
    { property: "og:url", content: url },
    { property: "og:image", content: imageUrl },
    { property: "og:image:width", content: String(NOTE_PREVIEW_WIDTH) },
    { property: "og:image:height", content: String(NOTE_PREVIEW_HEIGHT) },
    { property: "og:image:alt", content: `Preview of ${title}` },
    { name: "twitter:card", content: "summary_large_image" },
  ];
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
  const { pageTitle } = useOsChrome();
  const typo = data.typography;
  return (
    <div className="os-shell doc-surface min-h-screen bg-os-bg text-foreground">
      <div className="doc-canvas-outer flex justify-center pb-12 pt-4 bg-os-bg">
        <div
          className={cn(
            "doc-canvas rounded-xl border border-border bg-card",
            typo.fullWidth ? "w-full" : "w-full max-w-[1400px]",
            typo.font !== "default" && `doc-canvas--${typo.font}`,
            typo.smallText && "doc-canvas--small",
            typo.nestingGuides && "doc-canvas--guides",
          )}
        >
          {data.coverImageUrl && (
            <PageCover coverImageUrl={data.coverImageUrl} canEdit={false} onChange={() => {}} />
          )}
          <div className="px-4 sm:px-[54px] pt-12 pb-6">
            <div className="mb-1 pl-3 sm:pl-[54px]">
              <div className="flex items-start gap-3">
                {data.iconEmoji && (
                  <div className="flex h-[50px] shrink-0 items-center">
                    <PageIconPicker iconEmoji={data.iconEmoji} canEdit={false} onChange={() => {}} />
                  </div>
                )}
                <h1 className={cn(pageTitle, "doc-title min-w-0 flex-1 leading-tight select-text")}>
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
