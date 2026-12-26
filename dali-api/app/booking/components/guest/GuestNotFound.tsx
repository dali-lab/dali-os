import { ArtTiles } from "./ArtTiles";
import { GuestPage } from "./GuestShell";
import { linkArt } from "~/lib/link-art";
import { CORNER_SIZE } from "~/lib/link-art";

export function GuestNotFound() {
  const art = linkArt("not-found");
  return (
    <GuestPage className="flex flex-col items-center justify-center gap-6 px-5">
      <div className="relative">
        <ArtTiles tiles={art.corner} cols={CORNER_SIZE} rows={CORNER_SIZE} />
      </div>
      <div className="flex max-w-md flex-col items-center gap-2 text-center">
        <h1 className="text-2xl font-bold text-foreground">This booking link was not found</h1>
        <p className="text-sm text-muted-foreground">
          The link may have been removed or mistyped. The person who shared it can send a new one.
        </p>
      </div>
    </GuestPage>
  );
}
