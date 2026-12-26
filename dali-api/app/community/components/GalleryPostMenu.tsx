import { Download, Eye, EyeOff, Flag, FolderInput, FolderMinus, Link as LinkIcon, Trash2 } from "lucide-react";
import { Button } from "~/components/ui/Button";
import { useEffect, useId, useRef, useState } from "react";
import { useFetcher, useNavigate } from "react-router";
import { LayoutGrid, MoreHorizontal } from "lucide-react";
import { Modal, ModalHeader, ModalCancel } from "~/components/Modal";
import { modalCardClass } from "~/components/os-chrome";
import { Menu } from "~/components/ui/floating";
import { IconButton } from "~/components/ui/IconButton";
import { useDialog } from "~/components/ui/dialog";
import { useToast } from "~/components/ui/toast";
import type { GalleryTileData } from "~/community/lib/gallery.server";
import { GALLERY_REPORTS_TO_HIDE, galleryDownloadHref } from "~/community/lib/gallery";
import { AlbumCombobox, type AlbumSelection } from "./AlbumCombobox";

type MenuPost = Pick<GalleryTileData, "id" | "mine" | "hidden" | "canModerate"> &
  Partial<Pick<GalleryTileData, "albumId" | "albumTitle" | "canRemoveFromAlbum">>;

/** Copy link for everyone; Report for others' posts; Delete for your own; Hide or Restore for Core. */
export function GalleryPostMenu({
  post,
  leaveOnDelete = false,
  similar = false,
}: {
  post: MenuPost;
  /** On the post page, deleting or reporting goes back to the feed. */
  leaveOnDelete?: boolean;
  /** On tiles, a way to the post page's similar photos. */
  similar?: boolean;
}) {
  const fetcher = useFetcher<{ ok: boolean; error?: string }>();
  const dialog = useDialog();
  const toast = useToast();
  const navigate = useNavigate();
  const [moving, setMoving] = useState(false);
  const href = `/community/gallery/${post.id}`;
  const intent = useRef<string>("");
  const submit = (fields: Record<string, string>) => {
    intent.current = fields.intent;
    fetcher.submit({ postId: post.id, ...fields }, { method: "post", action: href });
  };

  // Leave only once the delete has landed, so the feed's reload doesn't still show it.
  const leaving = useRef(false);
  useEffect(() => {
    if (!fetcher.data) return;
    if (!fetcher.data.ok) {
      leaving.current = false;
      toast.error(fetcher.data.error ?? "Couldn't do that. Try again.");
    } else if (intent.current === "report") {
      toast.success("Reported. Thanks for letting us know.");
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [fetcher.data]);
  useEffect(() => {
    if (leaving.current && fetcher.state === "idle" && fetcher.data?.ok) {
      navigate("/community/gallery", { replace: true });
    }
  }, [fetcher.state, fetcher.data, navigate]);

  async function copyLink() {
    try {
      await navigator.clipboard.writeText(new URL(href, window.location.origin).toString());
      toast.success("Link copied.");
    } catch {
      toast.error("Couldn't copy the link.");
    }
  }

  async function report() {
    const reason = await dialog.prompt({
      title: "Report this post?",
      description: post.canModerate
        ? `Core will take a look. After ${GALLERY_REPORTS_TO_HIDE} reports it's hidden until Core reviews it.`
        : `It stops showing for you right away, and Core will take a look. After ${GALLERY_REPORTS_TO_HIDE} reports it's hidden for everyone until Core reviews it.`,
      label: "What's wrong with it? (optional)",
      confirmLabel: "Report",
      tone: "destructive",
    });
    if (reason === null) return;
    leaving.current = leaveOnDelete && !post.canModerate;
    submit({ intent: "report", reason });
  }

  async function remove() {
    const ok = await dialog.confirm({
      title: "Delete this post?",
      description: "The photo, its reactions and its comments go for good.",
      confirmLabel: "Delete",
      tone: "destructive",
    });
    if (!ok) return;
    leaving.current = leaveOnDelete;
    submit({ intent: "delete" });
  }

  return (
    <>
    <Menu
      align="right"
      ariaLabel="Actions for this photo"
      trigger={<IconButton label="Actions for this photo" icon={MoreHorizontal} size="md" className="rounded-full" />}
    >
      {similar && (
        <Menu.LinkItem to={`${href}#similar`} icon={<LayoutGrid className="size-icon" aria-hidden />}>
          More like this
        </Menu.LinkItem>
      )}
      <Menu.Item icon={<LinkIcon />} onSelect={copyLink}>Copy link</Menu.Item>
      {/* A document navigation, not a client one: the route redirects to a
          link S3 serves as an attachment, so the browser saves the file. */}
      <Menu.Item icon={<Download />} onSelect={() => window.location.assign(galleryDownloadHref(post.id))}>Download</Menu.Item>
      {post.mine && <Menu.Item icon={<FolderInput />} onSelect={() => setMoving(true)}>Move to album</Menu.Item>}
      {post.canRemoveFromAlbum && post.albumId && (
        <Menu.Item icon={<FolderMinus />} onSelect={() => submit({ intent: "move-to-album" })}>Remove from album</Menu.Item>
      )}
      {!post.mine && <Menu.Item icon={<Flag />} onSelect={report}>Report</Menu.Item>}
      {post.canModerate &&
        (post.hidden ? (
          <Menu.Item icon={<Eye />} onSelect={() => submit({ intent: "restore" })}>Restore post</Menu.Item>
        ) : (
          <Menu.Item icon={<EyeOff />} onSelect={() => submit({ intent: "hide" })}>Hide post</Menu.Item>
        ))}
      {post.mine && (
        <Menu.Item destructive icon={<Trash2 />} onSelect={remove}>
          Delete
        </Menu.Item>
      )}
    </Menu>
    {moving && (
      <MoveToAlbumDialog
        current={post.albumId && post.albumTitle ? { id: post.albumId, title: post.albumTitle } : null}
        onMove={(album) => {
          setMoving(false);
          submit({
            intent: "move-to-album",
            ...(album.id ? { albumId: album.id } : { albumTitle: album.title }),
          });
        }}
        onClose={() => setMoving(false)}
      />
    )}
    </>
  );
}

export function MoveToAlbumDialog({
  current,
  onMove,
  onClose,
}: {
  current: AlbumSelection | null;
  onMove: (album: AlbumSelection) => void;
  onClose: () => void;
}) {
  const titleId = useId();
  const [album, setAlbum] = useState<AlbumSelection | null>(current);
  const changed = album !== null && (album.id ?? album.title) !== (current?.id ?? current?.title);
  return (
    <Modal open onClose={onClose} labelledBy={titleId} containerClassName={modalCardClass("small")}>
      <ModalHeader titleId={titleId} title="Move to album" onClose={onClose} />
      <div className="os-form flex flex-col gap-1.5">
        <AlbumCombobox value={album} onChange={setAlbum} autoFocus />
      </div>
      <div className="mt-6 flex items-center justify-end gap-2">
        <ModalCancel onCancel={onClose} />
        <Button
          variant="primary"
          disabled={!changed}
          onClick={() => album && onMove(album)}
        >
          Move
        </Button>
      </div>
    </Modal>
  );
}
