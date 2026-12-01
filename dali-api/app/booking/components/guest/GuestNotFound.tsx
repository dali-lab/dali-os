import { ArtTiles } from "./ArtTiles";
import { linkArt } from "~/booking/lib/link-art";
import { CORNER_SIZE } from "~/booking/lib/link-art";

export function GuestNotFound() {
  const art = linkArt("not-found");
  return (
    <div className="guest-page light flex min-h-screen flex-col items-center justify-center gap-6 bg-white px-5 font-os text-os-fg">
      <div className="relative">
        <ArtTiles tiles={art.corner} cols={CORNER_SIZE} rows={CORNER_SIZE} />
      </div>
      <div className="flex max-w-md flex-col items-center gap-2 text-center">
        <h1 className="font-heading text-[32px] font-bold leading-9 text-navy">This booking link was not found</h1>
        <p className="text-sm leading-5 text-os-grey">
          The link may have been removed or mistyped. The person who shared it can send a new one.
        </p>
      </div>
    </div>
  );
}
