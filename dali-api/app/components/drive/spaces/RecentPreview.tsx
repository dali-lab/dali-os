import { useState } from "react";
import { cn } from "~/lib/cn";
import type { HomeItem } from "~/drive/lib/space-ui";
import { CardPreview } from "~/components/drive/CardPreview";
import { ItemDrawing, itemVisual } from "~/components/drive/ItemDrawing";
import { useFetchedJson } from "./use-fetched-json";

function ImageThumb({ item }: { item: HomeItem }) {
  const fetched = useFetchedJson<{ url: string }>(`/api/drive/preview?fileId=${encodeURIComponent(item.id)}`);
  const [loaded, setLoaded] = useState(false);
  return (
    <div className="relative h-full w-full">
      {!loaded && <ItemDrawing item={item} />}
      {fetched.status === "ready" && (
        <img
          src={fetched.data.url}
          alt=""
          onLoad={() => setLoaded(true)}
          className={cn("absolute inset-0 h-full w-full object-cover", loaded ? "" : "invisible")}
        />
      )}
    </div>
  );
}

export function RecentPreview({ item }: { item: HomeItem }) {
  if (itemVisual(item) === "image") return <ImageThumb item={item} />;
  if (item.preview) return <CardPreview pageId={item.id} preview={item.preview} />;
  return <ItemDrawing item={item} />;
}
