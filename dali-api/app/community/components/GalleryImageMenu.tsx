import type { ReactElement } from "react";
import { ContextMenu, Menu } from "~/components/ui/floating";
import { useDesktopVersion } from "~/lib/desktop";
import { galleryDownloadHref } from "~/community/lib/gallery";

// The desktop app's webview offers Save Image on a right-click but can't save
// a presigned link, so there the photo gets its own menu that saves the original.
export function GalleryImageMenu({ postId, children }: { postId: string; children: ReactElement }) {
  if (useDesktopVersion() === null) return children;
  return (
    <ContextMenu
      ariaLabel="Photo actions"
      items={<Menu.Item onSelect={() => window.location.assign(galleryDownloadHref(postId))}>Save image</Menu.Item>}
    >
      {children}
    </ContextMenu>
  );
}
