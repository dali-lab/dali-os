import { useState } from "react";
import { cn } from "~/lib/cn";
import type { HomeItem } from "~/drive/lib/space-ui";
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

function OpeningText({ lines }: { lines: string[] }) {
  return (
    <div data-testid="opening-text" aria-hidden className="h-full bg-os-well px-5 pt-4">
      <div className="h-full rounded-t-md bg-popover px-3 pt-3">
        <div className="flex h-full flex-col gap-1 overflow-hidden text-xs text-muted-foreground [mask-image:linear-gradient(to_bottom,black_65%,transparent)]">
          {lines.map((line, i) => (
            <p key={i} className={cn("shrink-0 [overflow-wrap:anywhere]", i === 0 ? "line-clamp-1 font-semibold text-foreground" : "line-clamp-2")}>
              {line}
            </p>
          ))}
        </div>
      </div>
    </div>
  );
}

export function RecentPreview({ item }: { item: HomeItem }) {
  if (itemVisual(item) === "image") return <ImageThumb item={item} />;
  if (item.openingLines?.length) return <OpeningText lines={item.openingLines} />;
  return <ItemDrawing item={item} />;
}
