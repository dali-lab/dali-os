import type { ReactNode } from "react";
import { Form } from "react-router";
import { Info } from "lucide-react";
import { useOsChrome } from "~/components/os-chrome";
import { ChartStringPanel } from "~/projects/components/ChartStringPanel";
import { cn } from "~/lib/cn";
import { EditableSection } from "~/components/EditableSection";
import { ProjectInfraSection } from "~/projects/components/ProjectInfraSection";
import { useUserTimeZone } from "~/hooks/useUserTimeZone";
import { PartnersSection } from "~/projects/components/detail/PartnersSection";
import { DescriptionSegment, DetailsSegment } from "~/projects/components/detail/DetailsSegments";
import { type LoaderData } from "~/projects/components/detail/types";
import { ACTIVITY_LABELS, relativeTime } from "~/projects/components/detail/constants";
import { PrincipalInvestigatorsSection, TeamSection } from "~/projects/components/detail/TeamSection";
import { MeetingsSection } from "~/projects/components/detail/MeetingsSection";
import { ChallengeSection } from "~/projects/components/detail/ChallengeSection";

export function OverviewTab({
  planning,
  project,
  teams,
  upcomingMeetings,
  showMeetings = true,
  recentActivity,
  canEdit,
  canEditFinance,
  canEditAssignmentLevel,
  canManagePartners,
  hasActivePartner,
  linkablePartnerOrgs,
  domainScopeGrid,
  plannedTerms,
  pisByTerm,
  coreMembers,
  currentTerm,
  chartStrings,
  allTermOptions,
  infra,
}: {
  // The epics & sprints timeline, rendered at the top of the body. Passed in
  // as an element so Overview doesn't have to re-declare all of Planning's
  // props just to forward them.
  planning: ReactNode;
  project: LoaderData["project"];
  teams: LoaderData["teams"];
  upcomingMeetings: LoaderData["upcomingMeetings"];
  // False under the os tab set, where meetings ride the Progress timeline.
  showMeetings?: boolean;
  recentActivity: LoaderData["recentActivity"];
  canEdit: boolean;
  canEditFinance: boolean;
  canEditAssignmentLevel: boolean;
  canManagePartners: boolean;
  hasActivePartner: boolean;
  linkablePartnerOrgs: LoaderData["linkablePartnerOrgs"];
  domainScopeGrid: LoaderData["domainScopeGrid"];
  plannedTerms: LoaderData["plannedTerms"];
  pisByTerm: LoaderData["pisByTerm"];
  coreMembers: LoaderData["coreMembers"];
  currentTerm: LoaderData["currentTerm"];
  chartStrings: LoaderData["chartStrings"];
  allTermOptions: LoaderData["allTermOptions"];
  infra: LoaderData["infra"];
}) {
  const tz = useUserTimeZone();
  // Under dali.os a section is a title over its content, not a box around it —
  // so the cards these sections hold stop showing a second border inside a first.
  const { sectionShell, sectionTitle } = useOsChrome();

  return (
    <div className="flex flex-col gap-4">
      {/* Epics & sprints timeline, on top — the planning view is the first
          thing the project page shows. */}
      {planning}

      {/* Description — separate from Project details */}
      <DescriptionSegment description={project.description} canEdit={canEdit} />

      <ChallengeSection
        currentTerm={currentTerm}
        plannedTerms={plannedTerms}
        domainScopeGrid={domainScopeGrid}
      />

      {/* Partner organizations funding this project. Core manages links. */}
      <PartnersSection
        partners={project.partners}
        linkablePartnerOrgs={linkablePartnerOrgs}
        canManage={canManagePartners}
      />

      {/* Project details. Editable as one section; commits via intent=details
          which expects the full field set. Section-level Save submits and
          closes; Cancel reverts (the wrapper remounts the body which resets
          defaultValue inputs). */}
      <DetailsSegment
        project={project}
        canEdit={canEdit}
        canEditFinance={canEditFinance}
      />

      {/* Payroll chart strings. Core-only, and its own section rather than a
          row inside Project details: that section commits as one
          full-replacement form, while each chart string is an append that
          supersedes its predecessor. It also carries its own fetcher.Form,
          which cannot nest inside the details Form. */}
      {canEditFinance && (
        <EditableSection
          title="Payroll chart strings"
          icon={<Info className="w-4 h-4" />}
          canEdit={false}
        >
          {() => (
            <ChartStringPanel
              chartStrings={chartStrings}
              termOptions={allTermOptions}
              currentTermId={currentTerm?.id ?? null}
            />
          )}
        </EditableSection>
      )}

      <ProjectInfraSection
        canEdit={canEdit}
        config={infra.config}
        view={infra.view}
        knownOrgs={infra.knownOrgs}
        setupErrors={infra.setupErrors}
      />

      {/* Principal Investigators — the Core member in charge of this project
          per term. Core (canEditFinance, mirroring the renewals surface) can
          reassign; everyone else sees a read-only roster. */}
      <section className={sectionShell}>
        <PrincipalInvestigatorsSection
          plannedTerms={plannedTerms}
          pisByTerm={pisByTerm}
          coreMembers={coreMembers}
          canEdit={canEditFinance}
          currentTermId={currentTerm?.id ?? null}
        />
      </section>

      {/* Team — read-only summary, separate from the editable details. */}
      <section className={sectionShell}>
        <TeamSection
          teams={teams}
          canEdit={canEditAssignmentLevel}
          currentTermCode={currentTerm?.code ?? null}
        />
      </section>

      {/* Next scheduled meetings for this project. Under the os tabs this is a
          tab of its own, so Overview stops rendering it here. */}
      {showMeetings && <MeetingsSection meetings={upcomingMeetings} />}

      {/* Recent project-scoped audit activity — editors only (the loader
          returns an empty list otherwise). Read-only. */}
      {canEdit && recentActivity.length > 0 && (
        <section className={sectionShell}>
          <h2 className={sectionTitle}>
            Recent activity
          </h2>
          <ul className={cn("flex flex-col gap-2", "rounded-os-card bg-os-container/40 p-4")}>
            {recentActivity.map((a) => (
              <li key={a.id} className="text-xs text-muted-foreground">
                <span className="text-foreground font-medium">{a.actorName}</span>{" "}
                {ACTIVITY_LABELS[a.action] ?? a.action}
                <span className="text-muted-foreground/70">
                  {" "}
                  · {relativeTime(a.createdAt)}
                </span>
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}
