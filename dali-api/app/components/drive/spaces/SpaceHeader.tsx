import { HardDrive, Lock, Shield, Users } from "lucide-react";
import { Avatar } from "~/components/ui/Avatar";
import { Popover } from "~/components/ui/floating";
import { OS_PANEL_CLASS } from "~/components/ui/floating/styles";
import { cn } from "~/lib/cn";
import {
  fixedSpaceHeader,
  membersChipLabel,
  spaceInfoCard,
  spaceSubtitle,
  type SpaceFacts,
  type SpaceKind,
} from "~/drive/lib/space-ui";
import { SpaceTile } from "./SpaceTile";
import { useFetchedJson } from "./use-fetched-json";

export type HeaderSpace = {
  kind: SpaceKind;
  id: string | null;
  name: string;
  iconEmoji: string | null;
  /** For a listing that is not a space of its own (All projects, Shared with me): the title and line to show. */
  title?: string;
  subtitle?: string;
};

const FIXED_ICON = { mine: HardDrive, lab: Users, core: Shield } as const;

function MembersChip({ facts }: { facts: SpaceFacts }) {
  const label = membersChipLabel(facts.kind, facts.memberCount);
  if (!label) return null;
  return (
    <Popover
      align="right"
      ariaLabel={label}
      trigger={
        <button
          type="button"
          data-testid="space-members-chip"
          className="inline-flex h-8 items-center gap-2 rounded-lg px-2 text-sm text-foreground hover:bg-os-hover touch:h-[40px]"
        >
          <span className="hidden gap-1 sm:inline-flex">
            {facts.members.slice(0, 3).map((m) => (
              <Avatar key={m.id} name={m.name} photoUrl={m.photoUrl} size="xs" />
            ))}
          </span>
          {label}
        </button>
      }
      panelClassName={cn(OS_PANEL_CLASS, "w-64")}
    >
      <ul data-testid="space-members-list" className="flex max-h-72 flex-col gap-0.5 overflow-y-auto">
        {facts.members.map((m) => (
          <li key={m.id} className="flex items-center gap-2 rounded-md px-2 py-1.5 text-sm text-foreground">
            <Avatar name={m.name} photoUrl={m.photoUrl} size="xs" />
            <span className="truncate">{m.name}</span>
          </li>
        ))}
        {facts.memberCount > facts.members.length && (
          <li className="px-2 py-1 text-xs text-muted-foreground">and {facts.memberCount - facts.members.length} more</li>
        )}
      </ul>
    </Popover>
  );
}

/** Facts about a project, course or Core space. My Drive and Lab have none to fetch. */
export function useSpaceFacts(space: HeaderSpace | null): SpaceFacts | null {
  const fixed = !space || space.kind === "mine" || space.kind === "lab";
  const fetched = useFetchedJson<SpaceFacts>(
    fixed ? null : `/api/drive/space?${new URLSearchParams({ kind: space.kind, ...(space.id ? { id: space.id } : {}) })}`,
  );
  return fetched.status === "ready" ? fetched.data : null;
}

export function spaceTitle(space: HeaderSpace): string {
  if (space.title) return space.title;
  return space.kind === "mine" || space.kind === "lab" || space.kind === "core" ? fixedSpaceHeader(space.kind).title : space.name;
}

export function spaceLine(space: HeaderSpace, facts: SpaceFacts | null): string {
  if (space.subtitle !== undefined) return space.subtitle;
  return spaceSubtitle(facts ?? { kind: space.kind, startTerm: null, partnerName: null });
}

export function SpaceIcon({ space }: { space: HeaderSpace }) {
  if (space.kind === "project" || space.kind === "course") {
    return <SpaceTile id={space.id ?? space.name} name={space.name} iconEmoji={space.iconEmoji} />;
  }
  const Icon = FIXED_ICON[space.kind];
  return <Icon className="size-icon shrink-0" aria-hidden />;
}

/** Who a space is for, beside Back and Forward while its top level is open. */
export function SpaceLine({ space, facts }: { space: HeaderSpace; facts: SpaceFacts | null }) {
  return (
    <div data-testid="space-line" className="hidden min-h-[28px] min-w-0 items-center gap-2 text-sm lg:flex text-muted-foreground">
      <SpaceIcon space={space} />
      <span data-testid="space-subtitle" className="truncate">
        {spaceLine(space, facts)}
      </span>
    </div>
  );
}

export function SpaceEnd({ facts, readOnly }: { facts: SpaceFacts | null; readOnly: boolean }) {
  return (
    <>
      {facts && <MembersChip facts={facts} />}
      {readOnly && (
        <span data-testid="space-read-only" className="inline-flex h-8 items-center gap-1.5 text-sm text-muted-foreground">
          <Lock className="size-icon-sm" aria-hidden />
          Read-only
        </span>
      )}
    </>
  );
}

export function SpaceInfoCard({ kind, name }: { kind: SpaceKind; name: string }) {
  const copy = spaceInfoCard(kind, name);
  if (!copy) return null;
  return (
    <p data-testid="space-info-card" className="rounded-os-card border border-border bg-card px-4 py-3 text-sm leading-relaxed text-muted-foreground">
      {copy}
    </p>
  );
}
