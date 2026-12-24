import { PageTitle } from "~/components/PageTitle";
import type { ReactNode } from "react";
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
          className="inline-flex h-8 items-center gap-2 rounded-full border border-border bg-card pl-1.5 pr-3 text-[13px] text-foreground hover:bg-os-hover"
        >
          <span className="inline-flex">
            {facts.members.slice(0, 3).map((m, i) => (
              <Avatar key={m.id} name={m.name} photoUrl={m.photoUrl} size="xs" className={cn("ring-2 ring-card", i > 0 && "-ml-1.5")} />
            ))}
          </span>
          {label}
        </button>
      }
      panelClassName={cn(OS_PANEL_CLASS, "w-64")}
    >
      <ul data-testid="space-members-list" className="flex max-h-72 flex-col gap-0.5 overflow-y-auto">
        {facts.members.map((m) => (
          <li key={m.id} className="flex items-center gap-2 rounded-md px-2 py-1.5 text-[13px] text-foreground">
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

/** The top of a space page: tile, name, the facts that exist, who is in it, and the New menu. */
export function SpaceHeader({ space, actions, readOnly = false }: { space: HeaderSpace; actions: ReactNode; readOnly?: boolean }) {
  const fixed = space.kind === "mine" || space.kind === "lab";
  const factsUrl = fixed
    ? null
    : `/api/drive/space?${new URLSearchParams({ kind: space.kind, ...(space.id ? { id: space.id } : {}) })}`;
  const fetched = useFetchedJson<SpaceFacts>(factsUrl);
  const facts = fetched.status === "ready" ? fetched.data : null;

  const title = space.title ?? (space.kind === "core" || fixed ? fixedSpaceHeader(space.kind as "mine" | "lab" | "core").title : space.name);
  const subtitle = space.subtitle !== undefined ? space.subtitle : facts
    ? spaceSubtitle(facts)
    : space.kind === "project" || space.kind === "course"
      ? spaceSubtitle({ kind: space.kind, startTerm: null, partnerName: null })
      : fixedSpaceHeader(space.kind as "mine" | "lab" | "core").subtitle;
  const Fixed = space.kind === "mine" || space.kind === "lab" || space.kind === "core" ? FIXED_ICON[space.kind] : null;

  return (
    <header data-testid="space-header" className="flex flex-wrap items-center gap-4">
      {Fixed ? (
        <span aria-hidden className="inline-flex h-14 w-14 shrink-0 items-center justify-center rounded-xl bg-os-container text-foreground">
          <Fixed className="h-6 w-6" />
        </span>
      ) : (
        <SpaceTile id={space.id ?? space.name} name={space.name} iconEmoji={space.iconEmoji} size="xl" />
      )}
      <div className="min-w-0 flex-1">
        <PageTitle className="truncate">
          <span data-testid="space-title">{title}</span>
        </PageTitle>
        <p data-testid="space-subtitle" className="truncate text-[13px] text-muted-foreground">
          {subtitle}
        </p>
      </div>
      {facts && <MembersChip facts={facts} />}
      {readOnly ? (
        <span data-testid="space-read-only" className="inline-flex h-8 items-center gap-1.5 rounded-full border border-border px-3 text-[13px] text-muted-foreground">
          <Lock className="h-3.5 w-3.5" />
          Read-only
        </span>
      ) : (
        actions
      )}
    </header>
  );
}

export function SpaceInfoCard({ kind, name }: { kind: SpaceKind; name: string }) {
  const copy = spaceInfoCard(kind, name);
  if (!copy) return null;
  return (
    <p data-testid="space-info-card" className="rounded-xl border border-border bg-card px-4 py-3 text-[13px] leading-relaxed text-muted-foreground">
      {copy}
    </p>
  );
}
