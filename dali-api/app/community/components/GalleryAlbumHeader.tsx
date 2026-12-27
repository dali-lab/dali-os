import { PageTitle } from "~/components/PageTitle";
import { useEffect, useId, useState } from "react";
import { useFetcher } from "react-router";
import { Check, Download, MoreHorizontal, Play } from "lucide-react";
import { cn } from "~/lib/cn";
import { Modal, ModalHeader, ModalCancel } from "~/components/Modal";
import { modalCardClass, useOsChrome } from "~/components/os-chrome";
import { NoResults } from "~/components/ui/empty-state/NoResults";
import { Button, buttonClasses } from "~/components/ui/Button";
import { IconButton } from "~/components/ui/IconButton";
import { Menu } from "~/components/ui/floating";
import { useDialog } from "~/components/ui/dialog";
import { useToast } from "~/components/ui/toast";
import type { AlbumHeader } from "~/community/lib/gallery-albums.server";
import {
  GALLERY_ALBUM_TITLE_MAX,
  albumMetaLine,
  parseAlbumTitle,
  photoCount,
} from "~/community/lib/gallery";

type CoverChoice = { id: string; imageUrl: string; color: string; caption: string | null };

export const validAlbumTitle = (value: string) =>
  parseAlbumTitle(value) ? null : `Use 1 to ${GALLERY_ALBUM_TITLE_MAX} characters.`;

export function GalleryAlbumHeader({
  album,
  photos,
  onSlideshow,
}: {
  album: AlbumHeader;
  photos: CoverChoice[];
  onSlideshow: () => void;
}) {
  const chrome = useOsChrome();
  const fetcher = useFetcher<{ ok: boolean; error?: string }>();
  const dialog = useDialog();
  const toast = useToast();
  const [choosingCover, setChoosingCover] = useState(false);

  const submit = (fields: Record<string, string>) =>
    fetcher.submit({ albumId: album.id, ...fields }, { method: "post", action: "/community/gallery" });

  useEffect(() => {
    if (fetcher.state !== "idle" || !fetcher.data) return;
    if (!fetcher.data.ok) toast.error(fetcher.data.error ?? "Couldn't update the album. Try again.");
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [fetcher.state, fetcher.data]);

  async function rename() {
    const title = await dialog.prompt({
      title: "Rename album",
      label: "Title",
      defaultValue: album.title,
      confirmLabel: "Save",
      validate: validAlbumTitle,
    });
    const next = title === null ? null : parseAlbumTitle(title);
    if (next && next !== album.title) submit({ intent: "album-rename", title: next });
  }

  async function remove() {
    const ok = await dialog.confirm({
      title: `Delete “${album.title}”?`,
      description: "Photos stay in the gallery.",
      confirmLabel: "Delete",
      tone: "destructive",
    });
    if (!ok) return;
    submit({ intent: "album-delete" });
  }

  return (
    <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
      <div className="min-w-0">
        <PageTitle className="break-words">{album.title}</PageTitle>
        <p className="text-sm text-muted-foreground" suppressHydrationWarning>
          {albumMetaLine(album)}
        </p>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <Button variant="secondary" onClick={onSlideshow} disabled={album.count === 0}>
          <Play className="size-icon" aria-hidden />
          Slideshow
        </Button>
        {album.count === 0 ? (
          <Button variant="secondary" disabled>
            <Download className="size-icon" aria-hidden />
            Download all
          </Button>
        ) : (
          <a href={`/community/gallery/albums/${album.id}/download`} className={buttonClasses("secondary")}>
            <Download className="size-icon" aria-hidden />
            Download all
          </a>
        )}
        {album.canManage && (
          <Menu
            align="right"
            ariaLabel="Album actions"
            trigger={<IconButton label="Album actions" icon={MoreHorizontal} size="md" />}
          >
            <Menu.Item onSelect={rename}>Rename</Menu.Item>
            <Menu.Item onSelect={() => setChoosingCover(true)}>Change cover</Menu.Item>
            <Menu.Item destructive onSelect={remove}>
              Delete
            </Menu.Item>
          </Menu>
        )}
      </div>
      {choosingCover && (
        <ChangeCoverDialog
          album={album}
          photos={photos}
          onPick={(postId) => {
            setChoosingCover(false);
            submit({ intent: "album-cover", postId });
          }}
          onClose={() => setChoosingCover(false)}
        />
      )}
    </div>
  );
}

function ChangeCoverDialog({
  album,
  photos,
  onPick,
  onClose,
}: {
  album: AlbumHeader;
  photos: CoverChoice[];
  onPick: (postId: string) => void;
  onClose: () => void;
}) {
  const titleId = useId();
  const [picked, setPicked] = useState<string | null>(album.coverPostId ?? photos[0]?.id ?? null);

  return (
    <Modal open onClose={onClose} labelledBy={titleId} containerClassName={modalCardClass("medium")}>
      <ModalHeader
        titleId={titleId}
        title="Change cover"
        subtitle={`${album.title} · ${photoCount(album.count)}`}
        onClose={onClose}
      />
      {photos.length === 0 && album.count > 0 && (
        <NoResults compact title="No photos match your search">
          Clear the search to pick from the whole album.
        </NoResults>
      )}
      {album.count === 0 && <p className="text-sm text-muted-foreground">This album has no photos to choose from.</p>}
      <ul className="grid max-h-[50vh] grid-cols-3 gap-2 overflow-y-auto p-1 sm:grid-cols-4">
        {photos.map((p) => (
          <li key={p.id}>
            <button
              type="button"
              aria-label={p.caption ?? "Photo"}
              aria-pressed={picked === p.id}
              onClick={() => setPicked(p.id)}
              className={cn(
                "relative block aspect-[4/3] w-full overflow-hidden rounded-os-item focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                picked === p.id && "ring-2 ring-os-accent-ink",
              )}
              style={{ backgroundColor: p.color }}
            >
              <img src={p.imageUrl} alt="" loading="lazy" className="h-full w-full object-cover" />
              {picked === p.id && (
                <span className="absolute right-1.5 top-1.5 inline-flex h-5 w-5 items-center justify-center rounded-full bg-os-accent text-os-on-accent">
                  <Check className="size-icon-sm" aria-hidden />
                </span>
              )}
            </button>
          </li>
        ))}
      </ul>
      <div className="mt-6 flex items-center justify-end gap-2">
        <ModalCancel onCancel={onClose} />
        <Button
          variant="primary"
          disabled={!picked || picked === album.coverPostId}
          onClick={() => picked && onPick(picked)}
        >
          Set as cover
        </Button>
      </div>
    </Modal>
  );
}
