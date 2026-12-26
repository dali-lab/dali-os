import { ChevronDown, FolderKanban, Users, UsersRound, type LucideIcon } from "lucide-react";
import { Avatar } from "~/components/ui/Avatar";
import { MultiSelect, type MultiSelectOption } from "~/components/ui/floating";
import { personOption } from "~/components/ui/PersonPicker";
import { cn } from "~/lib/cn";
import {
  ALL_PROJECTS,
  WHOLE_LAB,
  audienceSummary,
  audienceValue,
  audienceValues,
  isWholeLab,
  nextAudience,
  type Audience,
} from "~/core/lib/milestones";

export type Owner = { id: string; name: string; photoUrl?: string | null };
export type Named = { id: string; name: string };

export const MAX_STACKED = 3;

function Glyph({ icon: Icon }: { icon: LucideIcon }) {
  return (
    <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-os-well text-muted-foreground">
      <Icon className="size-icon-sm" aria-hidden />
    </span>
  );
}

export function audienceOptions({
  people,
  groups,
  projects,
  withProjects,
}: {
  people: Owner[];
  groups: Named[];
  projects: Named[];
  withProjects: boolean;
}): MultiSelectOption[] {
  const options: MultiSelectOption[] = [
    { value: WHOLE_LAB, label: "Whole lab", description: "Everyone in the lab", icon: <Glyph icon={Users} /> },
  ];
  if (withProjects) {
    options.push({
      value: ALL_PROJECTS,
      label: "All projects",
      description: "Shows on every project's timeline",
      icon: <Glyph icon={FolderKanban} />,
    });
    projects.forEach((p, i) =>
      options.push({
        value: audienceValue.project(p.id),
        label: p.name,
        description: "Project",
        icon: <Glyph icon={FolderKanban} />,
        separatorBefore: i === 0,
      }),
    );
  }
  groups.forEach((g, i) =>
    options.push({
      value: audienceValue.group(g.id),
      label: g.name,
      description: "Group",
      icon: <Glyph icon={UsersRound} />,
      separatorBefore: i === 0,
    }),
  );
  people.forEach((p, i) =>
    options.push({ ...personOption(p), value: audienceValue.owner(p.id), separatorBefore: i === 0 }),
  );
  return options;
}

export function AudienceTrigger({
  audience,
  people,
  groups,
  projects,
  open,
}: {
  audience: Audience;
  people: Owner[];
  groups: Named[];
  projects: Named[];
  open: boolean;
}) {
  const summary = audienceSummary(audience, {
    owners: people.map((p) => p.name),
    groups: groups.map((g) => g.name),
    projects: projects.map((p) => p.name),
  });
  const shown = people.slice(0, MAX_STACKED);
  const extra = people.length - shown.length;
  const everyone = [
    ...(audience.allProjects ? ["All projects"] : []),
    ...projects.map((p) => p.name),
    ...groups.map((g) => g.name),
    ...people.map((p) => p.name),
  ];
  const lab = isWholeLab(audience);
  return (
    <>
      <span className="flex min-w-0 items-center gap-2" title={lab ? undefined : everyone.join(", ")}>
        {people.length > 0 ? (
          <span className="flex shrink-0 items-center">
            {shown.map((o, i) => (
              <Avatar
                key={o.id}
                name={o.name}
                photoUrl={o.photoUrl}
                size="xs"
                className={cn("ring-2 ring-card", i > 0 && "-ml-1.5")}
              />
            ))}
            {extra > 0 && (
              <span className="-ml-1.5 flex h-5 min-w-5 items-center justify-center rounded-full bg-muted px-1 text-[10px] font-semibold text-foreground ring-2 ring-card">
                +{extra}
              </span>
            )}
          </span>
        ) : (
          <Glyph icon={lab ? Users : audience.allProjects || projects.length > 0 ? FolderKanban : UsersRound} />
        )}
        <span className={cn("truncate", lab && "text-muted-foreground")}>{summary}</span>
      </span>
      <ChevronDown
        className={cn(
          "size-icon-sm shrink-0 text-muted-foreground transition-transform duration-open",
          open && "rotate-180",
        )}
        aria-hidden
      />
    </>
  );
}

const withChosen = <T extends Named>(options: T[], chosen: T[]): T[] => [
  ...options,
  ...chosen.filter((c) => !options.some((o) => o.id === c.id)),
];

export function AudiencePicker({
  audience,
  people,
  groups,
  projects,
  chosen,
  withProjects,
  onChange,
  buttonClassName,
}: {
  audience: Audience;
  people: Owner[];
  groups: Named[];
  projects: Named[];
  chosen: { people: Owner[]; groups: Named[]; projects: Named[] };
  withProjects: boolean;
  onChange: (next: Audience) => void;
  buttonClassName?: string;
}) {
  const values = audienceValues(audience);
  return (
    <MultiSelect
      values={values}
      options={audienceOptions({
        people: withChosen(people, chosen.people),
        groups: withChosen(groups, chosen.groups),
        projects: withChosen(projects, chosen.projects),
        withProjects,
      })}
      ariaLabel="Assigned to"
      searchable
      searchPlaceholder="Search people, groups and projects"
      noMatchesLabel="Nothing matches that search."
      chips={false}
      buttonClassName={buttonClassName} bare
      renderTrigger={({ open }) => (
        <AudienceTrigger audience={audience} people={chosen.people} groups={chosen.groups} projects={chosen.projects} open={open} />
      )}
      onChange={(next) => onChange(nextAudience(values, next))}
    />
  );
}
