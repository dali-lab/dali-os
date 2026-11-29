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
import { Tooltip } from "~/components/ui/floating";
import type { Achievement, AchievementKey } from "~/members/lib/achievements.server";

// Medals for the profile's Activity tab. Each milestone gets its own shape and
// palette rather than one badge in four colours — they're read as a group, and
// silhouette separates them faster than hue does.

const MEDAL: Record<
  AchievementKey,
  { Icon: typeof Rocket; ring: string; fill: string; ink: string; shape: string }
> = {
  onboarded: {
    Icon: Compass,
    ring: "ring-accent-teal/30",
    fill: "bg-accent-teal/15",
    ink: "text-accent-teal",
    // Circle — the starting badge.
    shape: "rounded-full",
  },
  "first-term": {
    Icon: Rocket,
    ring: "ring-os-accent/30",
    fill: "bg-os-accent/15",
    ink: "text-os-accent",
    // Rounded square.
    shape: "rounded-xl",
  },
  "multi-domain": {
    Icon: Layers,
    ring: "ring-accent-green/30",
    fill: "bg-accent-green/15",
    ink: "text-accent-green",
    // Hexagon, via clip-path below.
    shape: "rounded-md [clip-path:polygon(25%_2%,75%_2%,100%_50%,75%_98%,25%_98%,0%_50%)]",
  },
  promoted: {
    Icon: TrendingUp,
    ring: "ring-accent-teal/30",
    fill: "bg-accent-teal/15",
    ink: "text-accent-teal",
    // Upward chevron.
    shape: "[clip-path:polygon(50%_0%,100%_38%,100%_100%,0%_100%,0%_38%)]",
  },
  veteran: {
    Icon: Trees,
    ring: "ring-os-amber",
    fill: "bg-os-amber/15",
    ink: "text-os-amber",
    // Shield.
    shape: "rounded-t-xl [clip-path:polygon(0%_0%,100%_0%,100%_62%,50%_100%,0%_62%)]",
  },
  student: {
    Icon: GraduationCap,
    ring: "ring-accent-pink/30",
    fill: "bg-accent-pink/15",
    ink: "text-accent-pink",
    // Rounded square, distinguished from first-term by hue and glyph.
    shape: "rounded-xl",
  },
  mentor: {
    Icon: Users,
    ring: "ring-accent-green/30",
    fill: "bg-accent-green/15",
    ink: "text-accent-green",
    // Arch — two figures under one roof.
    shape: "rounded-t-full",
  },
  "big-period": {
    Icon: Flame,
    ring: "ring-os-accent/30",
    fill: "bg-os-accent/15",
    ink: "text-os-accent",
    // Diamond.
    shape: "[clip-path:polygon(50%_0%,100%_50%,50%_100%,0%_50%)]",
  },
  "talent-scout": {
    Icon: UserSearch,
    ring: "ring-accent-yellow/40",
    fill: "bg-accent-yellow/20",
    ink: "text-os-amber",
    // Octagon.
    shape: "[clip-path:polygon(30%_0%,70%_0%,100%_30%,100%_70%,70%_100%,30%_100%,0%_70%,0%_30%)]",
  },
  prolific: {
    Icon: NotebookPen,
    ring: "ring-border",
    fill: "bg-muted",
    ink: "text-foreground",
    // Page with a folded corner.
    shape: "rounded-sm [clip-path:polygon(0%_0%,78%_0%,100%_22%,100%_100%,0%_100%)]",
  },
};

export function AchievementsBlock({
  achievements,
  showLocked = false,
}: {
  achievements: Achievement[];
  /** Admin and the member themself also see what's left to earn. */
  showLocked?: boolean;
}) {
  // Earned medals only — an unearned one is a list of things you haven't done,
  // which is worse to look at than nothing on your own profile and nobody
  // else's business on someone else's. The section itself always renders, so
  // the tab keeps its shape and the first medal appears in a place the member
  // has already seen.
  const earned = achievements.filter((a) => a.earned);
  const shown = showLocked ? [...earned, ...achievements.filter((a) => !a.earned)] : earned;
  const listRef = useRef<HTMLUListElement>(null);
  const [expanded, setExpanded] = useState(false);
  const [overflows, setOverflows] = useState(false);
  useEffect(() => {
    const el = listRef.current;
    if (!el) return;
    const measure = () => {
      const first = el.firstElementChild as HTMLElement | null;
      setOverflows(!!first && [...el.children].some((c) => (c as HTMLElement).offsetTop > first.offsetTop));
    };
    measure();
    if (typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, [shown.length]);
  return (
    <section className="flex flex-col gap-3 rounded-3xl bg-os-bg px-6 py-5">
      <div className="flex items-baseline justify-between gap-3">
        <h2 className="text-lg font-extrabold leading-6 text-foreground">Achievements</h2>
        <div className="flex items-baseline gap-3">
          {showLocked && achievements.length > 0 && (
            <span className="text-sm text-os-grey">
              {earned.length} of {achievements.length} unlocked
            </span>
          )}
            {(overflows || expanded) && (
          <button
            type="button"
            aria-expanded={expanded}
            aria-controls="achievements-list"
            onClick={() => setExpanded((v) => !v)}
            className="text-sm font-semibold text-os-accent hover:underline"
          >
            {expanded ? "See less" : `See more`}
          </button>
        )}
        </div>
      </div>

      <div>
        {shown.length === 0 && (
          <p className="text-sm text-os-muted italic">No achievements yet.</p>
        )}

        <ul
          ref={listRef}
          id="achievements-list"
          className={`flex flex-wrap items-start gap-4 ${expanded ? "" : "max-h-[80px] overflow-hidden"}`}
        >
          {shown.map((a) => (
            <li key={a.key} className="flex w-24 flex-col items-center gap-1.5">
              <Tooltip
                variant="rich"
                className="!max-w-[260px] !rounded-2xl !border-os-container/60 !bg-os-bg !p-0 !text-os-fg"
                content={<MedalCard achievement={a} />}
              >
                <span tabIndex={0} aria-label={`${a.title}: ${a.description}`} className="rounded-md">
                  {a.earned ? <Medal achievementKey={a.key} size="sm" /> : <LockedMedal size="sm" />}
                </span>
              </Tooltip>
              <span className={`text-center text-[11px] font-medium leading-tight ${a.earned ? "text-foreground" : "text-os-muted"}`}>
                {a.title}
              </span>
            </li>
          ))}
        </ul>

      </div>
    </section>
  );
}

function LockedMedal({ size }: { size: "sm" | "lg" }) {
  return (
    <span
      aria-hidden
      className={`flex items-center justify-center rounded-xl border-2 border-dashed !border-os-container-hi ${size === "lg" ? "h-16 w-16" : "h-11 w-11"}`}
    >
      <Lock className={`${size === "lg" ? "h-6 w-6" : "h-4 w-4"} text-os-muted`} strokeWidth={2} />
    </span>
  );
}

function Medal({ achievementKey, size }: { achievementKey: AchievementKey; size: "sm" | "lg" }) {
  const m = MEDAL[achievementKey];
  const { Icon } = m;
  return (
    <span
      aria-hidden
      className={`flex items-center justify-center ring-1 ${size === "lg" ? "h-16 w-16" : "h-11 w-11"} ${m.shape} ${m.fill} ${m.ring}`}
    >
      <Icon className={`${size === "lg" ? "h-7 w-7" : "h-5 w-5"} ${m.ink}`} strokeWidth={2} />
    </span>
  );
}

export function MedalCard({ achievement }: { achievement: Achievement }) {
  const m = MEDAL[achievement.key];
  return (
    <div className="flex flex-col overflow-hidden rounded-2xl">
      <div className={`flex items-center justify-center py-5 ${achievement.earned ? m.fill : "bg-os-card"}`}>
        {achievement.earned ? <Medal achievementKey={achievement.key} size="lg" /> : <LockedMedal size="lg" />}
      </div>
      <div className="flex flex-col gap-1 px-4 pb-4 pt-3 text-center">
        <span className="text-[15px] font-extrabold leading-5 text-foreground">{achievement.title}</span>
        <span className="text-[13px] leading-[18px] text-os-grey">{achievement.description}</span>
        <span
          className={`mx-auto mt-1.5 inline-flex items-center rounded-full px-2.5 py-0.5 text-[11px] font-bold ${
            achievement.earned ? `${m.fill} ${m.ink}` : "bg-os-card text-os-grey"
          }`}
        >
          {achievement.earned ? "Unlocked" : "Locked"}
        </span>
      </div>
    </div>
  );
}
