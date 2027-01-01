import { BookOpen, FolderKanban } from "lucide-react";
import { Link } from "react-router";
import { ThumbImage } from "~/components/ThumbImage";
import { DateStack } from "./DateStack";
import type { HomeUpdate } from "./home-updates";
import { HomeSection } from "./HomeSection";

export function LatestUpdates({ updates, tz }: { updates: HomeUpdate[]; tz: string }) {
  return (
    <HomeSection title="Latest updates" link={{ label: "Stories", to: "/stories" }}>
      <ul className="flex flex-col gap-3">
        {updates.map((u) => (
          <li key={u.id}>
            <Link to={u.href} className="group flex items-center gap-2">
              <DateStack at={u.at} tz={tz} />
              <Picture update={u} />
              <span className="flex min-w-0 flex-1 flex-col pl-1.5 wrap-anywhere">
                <span className="line-clamp-2 text-base font-semibold text-foreground group-hover:underline">{u.title}</span>
                <span className="truncate text-sm text-muted-foreground">{u.source}</span>
              </span>
            </Link>
          </li>
        ))}
      </ul>
    </HomeSection>
  );
}

function Picture({ update }: { update: HomeUpdate }) {
  const Icon = update.kind === "story" ? BookOpen : FolderKanban;
  const blank = (
    <span className="flex size-10 shrink-0 items-center justify-center rounded-os-item bg-muted text-muted-foreground">
      <Icon className="size-icon" aria-hidden />
    </span>
  );
  if (!update.imageUrl) return blank;
  return (
    <ThumbImage src={update.imageUrl} alt="" className="size-10 shrink-0 rounded-os-item object-cover" fallback={blank} />
  );
}
