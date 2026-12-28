import {
  Compass,
  Lock,
  Flame,
  GraduationCap,
  Layers,
  NotebookPen,
  Rocket,
  TrendingUp,
  Trees,
  UserSearch,
  Users,
} from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { useOsChrome } from "~/components/os-chrome";
import { Tooltip } from "~/components/ui/floating";
import type { Achievement, AchievementKey } from "~/members/lib/achievements.server";

const MEDAL: Record<
  AchievementKey,
  { Icon: typeof Rocket; ring: string; fill: string; ink: string; shape: string }
> = {
  onboarded: {
    Icon: Compass,
    ring: "ring-accent-teal/30",
    fill: "bg-accent-teal/15",
    ink: "text-accent-teal",
    shape: "rounded-full",
  },
  "first-term": {
    Icon: Rocket,
    ring: "ring-os-accent-ink/30",
    fill: "bg-os-accent-ink/15",
    ink: "text-os-accent-ink",
    shape: "rounded-os-item",
  },
  "multi-domain": {
    Icon: Layers,
    ring: "ring-accent-green/30",
    fill: "bg-accent-green/15",
    ink: "text-accent-green",
    shape: "rounded-md [clip-path:polygon(25%_2%,75%_2%,100%_50%,75%_98%,25%_98%,0%_50%)]",
  },
  promoted: {
    Icon: TrendingUp,
    ring: "ring-accent-teal/30",
    fill: "bg-accent-teal/15",
    ink: "text-accent-teal",
    shape: "[clip-path:polygon(50%_0%,100%_38%,100%_100%,0%_100%,0%_38%)]",
  },
  veteran: {
    Icon: Trees,
    ring: "ring-os-amber",
    fill: "bg-os-amber/15",
    ink: "text-os-amber",
    shape: "rounded-t-xl [clip-path:polygon(0%_0%,100%_0%,100%_62%,50%_100%,0%_62%)]",
  },
  student: {
    Icon: GraduationCap,
    ring: "ring-accent-pink/30",
    fill: "bg-accent-pink/15",
    ink: "text-accent-pink",
    shape: "rounded-os-item",
  },
  mentor: {
    Icon: Users,
    ring: "ring-accent-green/30",
    fill: "bg-accent-green/15",
    ink: "text-accent-green",
    shape: "rounded-t-full",
  },
  "big-period": {
    Icon: Flame,
    ring: "ring-os-accent-ink/30",
    fill: "bg-os-accent-ink/15",
    ink: "text-os-accent-ink",
    shape: "[clip-path:polygon(50%_0%,100%_50%,50%_100%,0%_50%)]",
  },
  "talent-scout": {
    Icon: UserSearch,
    ring: "ring-accent-yellow/40",
    fill: "bg-accent-yellow/20",
    ink: "text-os-amber",
    shape: "[clip-path:polygon(30%_0%,70%_0%,100%_30%,100%_70%,70%_100%,30%_100%,0%_70%,0%_30%)]",
  },
  prolific: {
    Icon: NotebookPen,
    ring: "ring-border",
    fill: "bg-muted",
    ink: "text-foreground",
    shape: "rounded-md [clip-path:polygon(0%_0%,78%_0%,100%_22%,100%_100%,0%_100%)]",
  },
};

export function AchievementsBlock({
  achievements,
  showLocked = false,
}: {
  achievements: Achievement[];
  showLocked?: boolean;
}) {
  const earned = achievements.filter((a) => a.earned);
  const shown = showLocked ? [...earned, ...achievements.filter((a) => !a.earned)] : earned;
  const listRef = useRef<HTMLUListElement>(null);
  const [expanded, setExpanded] = useState(false);
  const [overflows, setOverflows] = useState(false);
  // The first row's real height, so collapsed shows that row and no sliver of the next.
  const [rowHeight, setRowHeight] = useState<number | null>(null);
  useEffect(() => {
    const el = listRef.current;
    if (!el) return;
    const measure = () => {
      const first = el.firstElementChild as HTMLElement | null;
      const items = [...el.children] as HTMLElement[];
      setOverflows(!!first && items.some((c) => c.offsetTop > first.offsetTop));
      if (first) {
        const row = items.filter((c) => c.offsetTop === first.offsetTop);
        setRowHeight(Math.max(...row.map((c) => c.offsetTop + c.offsetHeight)) + first.offsetTop);
      }
    };
    measure();
    if (typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, [shown.length]);
  const { sectionTitle } = useOsChrome();
  if (shown.length === 0) return null;
  return (
    <section className="flex flex-col gap-3 rounded-os-card border border-border bg-card p-5">
      <div className="flex items-baseline justify-between gap-3">
        <h2 className={sectionTitle}>Achievements</h2>
        {(overflows || expanded) && (
          <button
            type="button"
            aria-expanded={expanded}
            aria-controls="achievements-list"
            onClick={() => setExpanded((v) => !v)}
            data-alt={expanded ? "See more" : "See less"}
            className="relative inline-grid justify-items-end text-sm font-semibold text-os-accent-ink hover:underline after:invisible after:[grid-area:1/1] after:content-[attr(data-alt)] touch:before:absolute touch:before:-inset-x-1.5 touch:before:-inset-y-[13px] touch:before:content-['']"
          >
            <span className="[grid-area:1/1]">{expanded ? "See less" : "See more"}</span>
          </button>
        )}
      </div>

      <ul
        ref={listRef}
        id="achievements-list"
        style={!expanded && rowHeight ? { maxHeight: rowHeight } : undefined}
        className={`relative flex flex-wrap items-start gap-4 p-0.5 ${expanded ? "" : "max-h-[84px] overflow-hidden"}`}
      >
        {shown.map((a) => (
          <li key={a.key} className="flex w-24 flex-col items-center gap-1.5">
            <Tooltip variant="rich" openOnTap content={<MedalCard achievement={a} />}>
              <span tabIndex={0} aria-label={`${a.title}: ${a.description}`} className="rounded-md">
                {a.earned ? <Medal achievementKey={a.key} /> : <LockedMedal />}
              </span>
            </Tooltip>
            <span className={`text-center text-xs font-medium leading-tight ${a.earned ? "text-foreground" : "text-os-muted"}`}>
              {a.title}
            </span>
          </li>
        ))}
      </ul>
    </section>
  );
}

function LockedMedal() {
  return (
    <span
      aria-hidden
      className="flex h-11 w-11 items-center justify-center rounded-os-item bg-os-well"
    >
      <Lock className="size-icon text-os-muted" />
    </span>
  );
}

function Medal({ achievementKey }: { achievementKey: AchievementKey }) {
  const m = MEDAL[achievementKey];
  const { Icon } = m;
  return (
    <span aria-hidden className={`flex h-11 w-11 items-center justify-center ring-1 ${m.shape} ${m.fill} ${m.ring}`}>
      <Icon className={`h-5 w-5 ${m.ink}`} />
    </span>
  );
}

export function MedalCard({ achievement }: { achievement: Achievement }) {
  return (
    <div className="flex max-w-[220px] flex-col gap-0.5">
      <span className="font-semibold">{achievement.title}</span>
      <span>{achievement.description}</span>
    </div>
  );
}
