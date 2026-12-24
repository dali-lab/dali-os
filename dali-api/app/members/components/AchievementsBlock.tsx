import {
  Compass,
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
import { Tooltip } from "~/components/ui/floating";
import { useOsChrome } from "~/components/os-chrome";
import { cn } from "~/lib/cn";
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
    ring: "ring-os-accent-ink/30",
    fill: "bg-os-accent-ink/15",
    ink: "text-os-accent-ink",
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
    ring: "ring-os-accent-ink/30",
    fill: "bg-os-accent-ink/15",
    ink: "text-os-accent-ink",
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
    shape: "rounded-md [clip-path:polygon(0%_0%,78%_0%,100%_22%,100%_100%,0%_100%)]",
  },
};

export function AchievementsBlock({ achievements }: { achievements: Achievement[] }) {
  // Earned medals only — an unearned one is a list of things you haven't done,
  // which is worse to look at than nothing on your own profile and nobody
  // else's business on someone else's. The section itself always renders, so
  // the tab keeps its shape and the first medal appears in a place the member
  // has already seen.
  const earned = achievements.filter((a) => a.earned);
  const { panel, sectionShell, sectionTitle } = useOsChrome();

  return (
    <section className={sectionShell}>
      <h2 className={sectionTitle}>Achievements</h2>

      <div className={cn(panel, "p-5")}>
        {earned.length === 0 && (
          <p className="text-sm text-muted-foreground">No achievements yet.</p>
        )}

        <ul className="grid grid-cols-4 gap-4 sm:grid-cols-6 lg:grid-cols-8">
          {earned.map((a) => {
            const m = MEDAL[a.key];
            const { Icon } = m;
            return (
              <li key={a.key} className="flex flex-col items-center gap-1.5">
                <Tooltip content={`${a.title} — ${a.description}`} variant="rich">
                  <span
                    aria-hidden
                    className={`flex h-11 w-11 items-center justify-center ring-1 ${m.shape} ${m.fill} ${m.ring}`}
                  >
                    <Icon className={`h-5 w-5 ${m.ink}`} strokeWidth={2} />
                  </span>
                </Tooltip>
                <span className="text-center text-xs font-medium leading-tight text-foreground">
                  {a.title}
                </span>
                <span className="sr-only">{a.description}</span>
              </li>
            );
          })}
        </ul>
      </div>
    </section>
  );
}
