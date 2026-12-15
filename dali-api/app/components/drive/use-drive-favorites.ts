import { useCallback } from "react";
import type { DriveItem } from "~/drive/lib/drive.server";
import { FAVORITES_SPACE_KEY } from "~/drive/lib/drive-spaces";
import { setPageFavorite } from "~/components/favorites-live";
import type { useToast } from "~/components/ui/toast";

const isFavoritable = (item: DriveItem) => item.type === "doc" || item.type === "folder" || item.type === "form";

/** Starring and unstarring that show at once and roll back if the server refuses. */
export function useDriveFavorites({
  patchItem,
  refresh,
  toast,
}: {
  patchItem: (itemId: string, patch: Partial<DriveItem>) => void;
  refresh: (scopeIds?: string[]) => void;
  toast: ReturnType<typeof useToast>;
}) {
  const toggle = useCallback(
    async (item: DriveItem) => {
      if (!isFavoritable(item)) return;
      const next = !item.favorited;
      patchItem(item.id, { favorited: next });
      if (await setPageFavorite(item.id, next)) {
        refresh([FAVORITES_SPACE_KEY]);
        return;
      }
      patchItem(item.id, { favorited: !next });
      toast.error("Couldn't update favorites");
    },
    [patchItem, refresh, toast],
  );

  const addAll = useCallback(
    (items: DriveItem[]) => {
      const toStar = items.filter((i) => isFavoritable(i) && !i.favorited);
      if (toStar.length === 0) {
        toast.info("Already in Favorites");
        return;
      }
      for (const i of toStar) patchItem(i.id, { favorited: true });
      void Promise.all(toStar.map((i) => setPageFavorite(i.id, true))).then((results) => {
        const failed = toStar.filter((_, n) => !results[n]);
        for (const i of failed) patchItem(i.id, { favorited: false });
        if (failed.length > 0) toast.error("Couldn't add everything to Favorites");
        if (failed.length < toStar.length) {
          const added = toStar.length - failed.length;
          toast.success(added === 1 ? "Added to Favorites" : `Added ${added} items to Favorites`);
          refresh([FAVORITES_SPACE_KEY]);
        }
      });
    },
    [patchItem, refresh, toast],
  );

  return { toggle, addAll };
}
