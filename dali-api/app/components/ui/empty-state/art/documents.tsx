import { Clock, Star } from "lucide-react";
import { IconBadge, Row, Sheet } from "../parts";

function StarredArt() {
  return (
    <div
      data-empty-state-art="starred"
      className="relative flex h-14 w-24 flex-col gap-1.5 rounded-lg border-2 border-dashed border-os-container-hi p-2"
      aria-hidden
    >
      <Row className="opacity-60" />
      <Row className="opacity-40" width="w-8" />
      <IconBadge icon={<Star className="h-3 w-3 fill-current" />} />
    </div>
  );
}

function RecentArt() {
  return (
    <div
      data-empty-state-art="recent"
      className="relative flex h-14 w-24 items-end justify-center gap-1.5 rounded-lg border-2 border-dashed border-os-container-hi px-2"
      aria-hidden
    >
      <Sheet className="h-[34px] opacity-60" />
      <Sheet className="h-[42px] opacity-40" />
      <IconBadge icon={<Clock className="h-3 w-3" strokeWidth={2.5} />} />
    </div>
  );
}

export const documentsArt = {
  starred: StarredArt,
  recent: RecentArt,
};
