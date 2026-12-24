import { useState } from "react";
import { ChevronDown, ChevronUp, Plus } from "lucide-react";
import { AnswerValue } from "~/forms/components/AnswerValue";
import { ProjectIcon } from "~/components/ProjectIcon";
import { Avatar } from "~/components/ui/Avatar";
import { Button } from "~/components/ui/Button";
import { Combobox } from "~/components/ui/floating";
import { cn } from "~/lib/cn";
import { splitBidFields, type BidField, type ProjectAnswers } from "../lib/bid-fields";
import type { DomainLevel, Preference } from "../lib/staffing-board";

type BoardProject = { id: string; name: string; iconEmoji?: string | null };

export type BidPanelMember = {
  userId: string;
  firstName: string;
  lastName: string;
  photoUrl?: string | null;
  domainLevels?: DomainLevel[];
};

type BidPanelBodyProps = {
  member: BidPanelMember;
  preferences: Preference[];
  bidFields: BidField[];
  projectNames: Record<string, string>;
  boardProjects: BoardProject[];
  assignedProjectIds: string[];
  staffedCounts: Record<string, number>;
  canManage: boolean;
  onPlace: (projectId: string) => void;
};

type RankedProject = { projectId: string; rank: number; notes: string | null };

// A bid ranks projects; its domain + level are bookkeeping the card's chips already cover.
function rankedProjects(preferences: Preference[]): RankedProject[] {
  const byProject = new Map<string, RankedProject>();
  for (const p of preferences) {
    const existing = byProject.get(p.projectId);
    if (existing) {
      existing.rank = Math.min(existing.rank, p.preferenceRank);
      if (!existing.notes && p.notes) existing.notes = p.notes;
    } else {
      byProject.set(p.projectId, { projectId: p.projectId, rank: p.preferenceRank, notes: p.notes });
    }
  }
  return [...byProject.values()].sort((a, b) => a.rank - b.rank);
}

const SECTION_TITLE = "text-xs font-bold text-muted-foreground uppercase tracking-wider mb-2";

export function BidPanelBody({
  member,
  preferences,
  bidFields,
  projectNames,
  boardProjects,
  assignedProjectIds,
  staffedCounts,
  canManage,
  onPlace,
}: BidPanelBodyProps) {
  const assigned = new Set(assignedProjectIds);
  const boardIds = new Set(boardProjects.map((p) => p.id));
  const ranked = rankedProjects(preferences);
  const rankedIds = new Set(ranked.map((p) => p.projectId));
  const otherProjects = boardProjects.filter((p) => !rankedIds.has(p.id));
  const { general, projects: answerGroups } = splitBidFields(bidFields, Object.values(projectNames));
  const name = `${member.firstName} ${member.lastName}`;
  const placedOn = assignedProjectIds.map((id) => projectNames[id]).filter(Boolean);
  const noBid = ranked.length === 0 && bidFields.length === 0;

  const groupName = (g: ProjectAnswers) => {
    if (g.projectName) return g.projectName;
    const byRank = g.rank !== null ? ranked.find((p) => p.rank === g.rank) : undefined;
    return byRank ? (projectNames[byRank.projectId] ?? g.title) : g.title;
  };

  return (
    <div className="space-y-7">
      <section className="space-y-3">
        <div className="flex items-center gap-3">
          <Avatar photoUrl={member.photoUrl} name={name} size="lg" userId={member.userId} />
          <div className="min-w-0">
            <p className="text-xl font-extrabold tracking-tight text-foreground truncate">{name}</p>
            <p className="text-sm text-muted-foreground">
              {placedOn.length > 0 ? `On ${placedOn.join(", ")}` : "Unassigned"}
            </p>
          </div>
        </div>
        {(member.domainLevels?.length ?? 0) > 0 && (
          <ul className="flex flex-wrap gap-1.5" aria-label="Domains">
            {member.domainLevels!.map((d) => (
              <li
                key={d.domainId}
                className="rounded-[6px] border border-border px-2 py-0.5 text-xs font-semibold text-foreground"
              >
                {d.domainName} <span className="font-medium text-muted-foreground">{d.level}</span>
              </li>
            ))}
          </ul>
        )}
      </section>

      {noBid && (
        <p className="text-sm text-muted-foreground">
          {canManage && otherProjects.length > 0
            ? "No bid this cycle. Place them on a project below."
            : "No bid this cycle."}
        </p>
      )}

      {(ranked.length > 0 || (canManage && otherProjects.length > 0)) && (
        <section className="space-y-2">
          {ranked.length > 0 && (
            <>
              <h3 className={SECTION_TITLE}>Ranked projects</h3>
              <ol className="rounded-os-card bg-os-card divide-y divide-border overflow-hidden border border-os-container">
                {ranked.map((p, i) => (
                  <li
                    key={p.projectId}
                    className={cn("flex items-start gap-3 px-3.5 py-2.5", assigned.has(p.projectId) && "bg-os-accent/[0.07]")}
                  >
                    <span
                      className={cn(
                        "w-5 flex-shrink-0 text-lg font-extrabold leading-6",
                        i === 0 ? "text-os-accent" : "text-muted-foreground",
                      )}
                    >
                      {p.rank}
                    </span>
                    <div className="min-w-0 flex-1">
                      <p className="text-sm font-bold leading-6 text-foreground">
                        {projectNames[p.projectId] ?? p.projectId}
                      </p>
                      {p.notes && <p className="mt-0.5 text-sm text-muted-foreground whitespace-pre-wrap">{p.notes}</p>}
                    </div>
                    <PlaceControl
                      isAssigned={assigned.has(p.projectId)}
                      canPlace={canManage && boardIds.has(p.projectId)}
                      primary={i === 0}
                      onPlace={() => onPlace(p.projectId)}
                    />
                  </li>
                ))}
              </ol>
            </>
          )}
          {canManage && otherProjects.length > 0 && (
            <Combobox
              value=""
              ariaLabel="Place on another project"
              placeholder="Place on another project"
              icon={<Plus className="h-3.5 w-3.5" aria-hidden />}
              emptyLabel="No projects match"
              options={otherProjects.map((p) => ({
                value: p.id,
                label: p.name,
                icon: <ProjectIcon iconEmoji={p.iconEmoji} />,
                disabled: assigned.has(p.id),
              }))}
              renderLabel={(o) => (
                <span className="flex min-w-0 flex-1 items-center gap-2">
                  <span className="flex-1 truncate">{o.label}</span>
                  <span className="text-xs text-muted-foreground tabular-nums">
                    {assigned.has(o.value) ? "Assigned" : `${staffedCounts[o.value] ?? 0} staffed`}
                  </span>
                </span>
              )}
              onChange={(projectId) => projectId && onPlace(projectId)}
              className="w-full rounded-os-item border border-dashed border-border px-3 py-2 text-sm text-foreground hover:bg-muted/40"
            />
          )}
        </section>
      )}

      {general.length > 0 && (
        <section>
          <h3 className={SECTION_TITLE}>About this bid</h3>
          <AnswerList fields={general} />
        </section>
      )}

      {answerGroups.length > 0 && (
        <section>
          <h3 className={SECTION_TITLE}>Why each project</h3>
          <div className="flex flex-col gap-2">
            {answerGroups.map((g, i) => (
              <ProjectAnswersCard key={`${g.title}-${i}`} rank={g.rank} name={groupName(g)} fields={g.fields} defaultOpen={i === 0} />
            ))}
          </div>
        </section>
      )}
    </div>
  );
}

function AnswerList({ fields }: { fields: BidField[] }) {
  return (
    <dl className="flex flex-col gap-3">
      {fields.map((f, k) => (
        <div key={k}>
          <dt className="text-xs font-semibold text-muted-foreground">{f.label}</dt>
          <dd className="mt-1 text-sm leading-relaxed text-foreground whitespace-pre-wrap">
            <AnswerValue value={f.value} files={f.files} kind={f.kind} />
          </dd>
        </div>
      ))}
    </dl>
  );
}

function ProjectAnswersCard({
  rank,
  name,
  fields,
  defaultOpen,
}: {
  rank: number | null;
  name: string;
  fields: BidField[];
  defaultOpen: boolean;
}) {
  const [open, setOpen] = useState(defaultOpen);
  const canOpen = fields.length > 0;
  return (
    <div className="rounded-os-card bg-os-card border border-os-container">
      <button
        type="button"
        aria-expanded={canOpen ? open : undefined}
        disabled={!canOpen}
        onClick={() => setOpen((o) => !o)}
        className="flex w-full items-center gap-2.5 px-4 py-3 text-left disabled:cursor-default"
      >
        {rank !== null && (
          <span className={cn("w-5 flex-shrink-0 text-lg font-extrabold", rank === 1 ? "text-os-accent" : "text-muted-foreground")}>
            {rank}
          </span>
        )}
        <span className="flex-1 text-sm font-bold text-foreground">{name}</span>
        {canOpen && !open && (
          <span className="text-xs text-muted-foreground">
            {fields.length} {fields.length === 1 ? "answer" : "answers"}
          </span>
        )}
        {canOpen &&
          (open ? (
            <ChevronUp className="h-4 w-4 text-muted-foreground" aria-hidden />
          ) : (
            <ChevronDown className="h-4 w-4 text-muted-foreground" aria-hidden />
          ))}
      </button>
      {open && canOpen && (
        <div className="px-4 pb-4">
          <AnswerList fields={fields} />
        </div>
      )}
    </div>
  );
}

function PlaceControl({
  isAssigned,
  canPlace,
  primary,
  onPlace,
}: {
  isAssigned: boolean;
  canPlace: boolean;
  primary: boolean;
  onPlace: () => void;
}) {
  if (isAssigned) {
    return <span className="flex-shrink-0 pt-1 text-xs font-medium text-os-accent">✓ Assigned here</span>;
  }
  if (!canPlace) return null;
  return (
    <Button size="xs" variant={primary ? "primary" : "secondary"} onClick={onPlace} className="flex-shrink-0">
      Place here
    </Button>
  );
}
