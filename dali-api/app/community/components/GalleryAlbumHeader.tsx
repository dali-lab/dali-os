import { useEffect, useId, useRef, useState } from "react";
import { useFetcher, useNavigate } from "react-router";
import { Check, Download, MoreHorizontal, Play } from "lucide-react";
import { cn } from "~/lib/cn";
import { Modal, ModalHeader } from "~/components/Modal";
import { modalCardClass, useOsChrome } from "~/components/os-chrome";
import { Button, buttonClasses } from "~/components/ui/Button";
import { IconButton } from "~/components/ui/IconButton";
import { Menu } from "~/components/ui/floating";
import { useDialog } from "~/components/ui/dialog";
import { useToast } from "~/components/ui/toast";
import type { AlbumHeader } from "~/community/lib/gallery-albums.server";
import {
  GALLERY_ALBUM_TITLE_MAX,
  albumMetaLine,
  galleryFeedHref,
  parseAlbumTitle,
  photoCount,
} from "~/community/lib/gallery";

type CoverChoice = { id: string; imageUrl: string; color: string; caption: string | null };

export const validAlbumTitle = (value: string) =>
  parseAlbumTitle(value) ? null : `Use 1 to ${GALLERY_ALBUM_TITLE_MAX} characters.`;

/** The album page's title line: name and meta on the left; Slideshow, Download all and the manage menu on the right. */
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
  const navigate = useNavigate();
  const [choosingCover, setChoosingCover] = useState(false);
  const leaving = useRef(false);

  const submit = (fields: Record<string, string>) =>
    fetcher.submit({ albumId: album.id, ...fields }, { method: "post", action: "/community/gallery" });

  useEffect(() => {
    if (fetcher.state !== "idle" || !fetcher.data) return;
    if (!fetcher.data.ok) toast.error(fetcher.data.error ?? "Couldn't update the album. Try again.");
    else if (leaving.current) navigate(galleryFeedHref({ view: "albums" }), { replace: true });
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
      title: `Delete "${album.title}"?`,
      description: "Photos stay in the gallery.",
      confirmLabel: "Delete",
      tone: "destructive",
    });
    if (!ok) return;
    leaving.current = true;
    submit({ intent: "album-delete" });
  }

  return (
    <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
      <div className="min-w-0">
        <h1 className={cn(chrome.pageTitle, "break-words")}>{album.title}</h1>
        <p className="text-sm text-os-grey" suppressHydrationWarning>
          {albumMetaLine(album)}
        </p>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <Button variant="secondary" onClick={onSlideshow} disabled={album.count === 0}>
          <Play className="h-4 w-4" aria-hidden />
          Slideshow
        </Button>
        <a
          href={`/community/gallery/albums/${album.id}/download`}
          className={buttonClasses("secondary")}
          aria-disabled={album.count === 0}
        >
          <Download className="h-4 w-4" aria-hidden />
          Download all
        </a>
        {album.canManage && (
          <Menu
            align="right"
            ariaLabel="Album actions"
            trigger={<IconButton label="Album actions" icon={MoreHorizontal} className="h-9 w-9" />}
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
    <Modal open onClose={onClose} labelledBy={titleId} containerClassName={modalCardClass("max-w-[520px]")}>
      <ModalHeader
        titleId={titleId}
        title="Change cover"
        subtitle={`${album.title} · ${photoCount(album.count)}`}
        onClose={onClose}
      />
      <ul className="grid max-h-[50vh] grid-cols-3 gap-2 overflow-y-auto p-1 sm:grid-cols-4">
        {photos.map((p) => (
          <li key={p.id}>
            <button
              type="button"
              aria-label={p.caption ?? "Photo"}
              aria-pressed={picked === p.id}
              onClick={() => setPicked(p.id)}
              className={cn(
                "relative block aspect-[4/3] w-full overflow-hidden rounded-os-item focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-os-accent",
                picked === p.id && "ring-2 ring-os-accent",
              )}
              style={{ backgroundColor: p.color }}
            >
              <img src={p.imageUrl} alt="" loading="lazy" className="h-full w-full object-cover" />
              {picked === p.id && (
                <span className="absolute right-1.5 top-1.5 inline-flex h-5 w-5 items-center justify-center rounded-full bg-os-accent text-os-bg">
                  <Check className="h-3 w-3" aria-hidden />
                </span>
              )}
            </button>
          </li>
        ))}
      </ul>
      <div className="mt-6 flex items-center justify-end gap-2">
        <button type="button" onClick={onClose} className="os-btn-ghost">
          Cancel
        </button>
        <button
          type="button"
          disabled={!picked || picked === album.coverPostId}
          onClick={() => picked && onPick(picked)}
          className="os-btn-primary disabled:opacity-50"
        >
          Set as cover
        </button>
      </div>
    </Modal>
  );
}
