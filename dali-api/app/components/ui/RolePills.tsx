import { cn } from "~/lib/cn";
import { Tooltip } from "~/components/ui/floating";

export type RolePillSize = "sm" | "md";

export interface RolePillsProps {
  isAdmin?: boolean;
  isCore?: boolean;
  coreTitles?: string[];
  domainRoles?: Array<{ domainName: string; level?: string }>;
  size?: RolePillSize;
  showLevel?: boolean;
  className?: string;
}

const SIZES: Record<RolePillSize, string> = {
  sm: "text-xs px-1.5 py-0.5",
  md: "text-xs px-2 py-0.5",
};

const PILL_BASE = "inline-flex items-center rounded-md font-medium";
// Admin is the one role the brand shell singles out with the accent tone —
// the pill stands apart from the neutral ones beside it.
const OS_ADMIN_TONE = "bg-os-accent-ink/15 text-os-accent-ink";
const DEFAULT_TONE = "bg-muted text-foreground";

export function RolePills({
  isAdmin,
  isCore,
  coreTitles,
  domainRoles,
  size = "md",
  showLevel = false,
  className,
}: RolePillsProps) {
  const adminTone = OS_ADMIN_TONE;
  const sizeClass = SIZES[size];
  return (
    <span className={cn("inline-flex flex-wrap gap-1", className)}>
      {isAdmin && (
        <Tooltip
          content="Full system access — can manage all settings, members, and data."
          variant="rich"
        >
          <span className={cn(PILL_BASE, adminTone, sizeClass)}>Admin</span>
        </Tooltip>
      )}
      {isCore && (
        <Tooltip
          content="Core team member — broad lab access including hiring, staffing, and internal tools."
          variant="rich"
        >
          <span className={cn(PILL_BASE, DEFAULT_TONE, sizeClass)}>Core</span>
        </Tooltip>
      )}
      {coreTitles?.map((title) => (
        <Tooltip key={`core-${title}`} content={`Core role: ${title}`} variant="rich">
          <span className={cn(PILL_BASE, DEFAULT_TONE, sizeClass)}>
            {title}
          </span>
        </Tooltip>
      ))}
      {domainRoles?.map((role, i) => (
        <Tooltip
          key={`domain-${role.domainName}-${i}`}
          content={
            role.level
              ? `Domain Lead for ${role.domainName} (Level ${role.level})`
              : `Domain Lead for ${role.domainName}`
          }
          variant="rich"
        >
          <span className={cn(PILL_BASE, DEFAULT_TONE, sizeClass)}>
            {showLevel && role.level
              ? `${role.domainName} · ${role.level}`
              : role.domainName}
          </span>
        </Tooltip>
      ))}
    </span>
  );
}
