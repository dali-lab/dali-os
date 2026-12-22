import { useMemo } from "react";
import {
  redirect,
  useActionData,
  useSearchParams,
  type ShouldRevalidateFunctionArgs,
} from "react-router";
import { PageRowControlsScope, PageTabRow } from "~/components/os-page";
import { useMediaQuery } from "~/hooks/useIsMobile";
import { useFeatureFlag } from "~/components/FeatureFlags";
import { cn } from "~/lib/cn";
import { PresenceProvider } from "~/components/collab/PresenceProvider";
import { PresenceBar } from "~/components/collab/PresenceBar";
import type { Route } from "./+types/projects.$id";
import { requireAuth, redirectToPortalUnlessLabMember } from "~/lib/auth";
import { redirectToLogin } from "~/lib/login-next";
import { ProjectViewSwitch } from "../components/ProjectViewSwitch";
import { ProjectIcon } from "~/components/ProjectIcon";
import { isCore, isProjectMember } from "~/lib/roles";
import { ProjectMentorshipTab } from "~/mentorship/components/ProjectMentorshipTab";
import { DriveBrowser } from "~/components/drive/DriveBrowser";
import { LEGACY_TAB_TO_TAB } from "../lib/project-tabs";
import { loadProjectDetail } from "../lib/project-detail.server";
import { runProjectDetailAction } from "../lib/project-detail-actions.server";
import {
  OS_TABS,
  OS_TAB_ICONS,
  OS_TAB_LABELS,
  isOsTab,
  isTab,
  type OsTab,
  type Tab,
} from "~/projects/components/detail/constants";
import { ProjectHeader } from "~/projects/components/detail/ProjectHeader";
import { DeleteProjectSection, SaveAsTemplateSection, ScopeTab } from "~/projects/components/detail/ProjectSettings";
import { OverviewTab } from "~/projects/components/detail/OverviewTab";
import { ProjectOverview } from "~/projects/components/detail/ProjectOverview";
import { ProjectDriveTab } from "~/projects/components/detail/ProjectDriveTab";
import { ProgressTab } from "~/projects/progress/ProgressTab";

export const meta: Route.MetaFunction = ({ data }) => {
  const p = (data as { project?: { name: string } } | undefined)?.project;
  return [{ title: p ? `${p.name} · Projects · DALI OS` : "Project · DALI OS" }];
};

export const handle = {
  breadcrumb: (data: unknown) => {
    const p = (
      data as { project?: { id: string; name: string; iconEmoji: string | null } } | undefined
    )?.project;
    if (!p) return null;
    // Return a one-crumb sub-trail so the project's name carries its icon
    // (emoji, or the neutral fallback glyph) — matching the hub, search, etc.
    return [{ label: p.name, to: `/projects/${p.id}`, icon: <ProjectIcon iconEmoji={p.iconEmoji} />, emoji: p.iconEmoji }];
  },
  headerAction: (data: unknown) => {
    const d = data as { project?: { id: string }; showcasePublished?: boolean } | undefined;
    if (!d?.project) return null;
    return (
      <ProjectViewSwitch
        projectId={d.project.id}
        current="internal"
        showcasePublished={d.showcasePublished === true}
      />
    );
  },
  favoriteRoute: true,
};


export async function loader(args: Route.LoaderArgs) {
  return loadProjectDetail(args);
}

// `tab` and `month` only matter to the Meetings month grid; everything else on
// this page (?task=, ?epic=, ?sprint=, ?view=) is client-only. Every other tab's
// data is loaded up front, so switching to or between them needs no loader run.
const LOADER_SEARCH_PARAMS = ["tab", "month"] as const;

export function shouldRevalidate({
  currentUrl,
  nextUrl,
  formMethod,
  defaultShouldRevalidate,
}: ShouldRevalidateFunctionArgs) {
  // Must not swallow an explicit revalidator.revalidate() (same URL), which
  // the page relies on to refresh after a mutation.
  if (
    !formMethod &&
    currentUrl.pathname === nextUrl.pathname &&
    currentUrl.search !== nextUrl.search
  ) {
    const changed = (key: (typeof LOADER_SEARCH_PARAMS)[number]) =>
      currentUrl.searchParams.get(key) !== nextUrl.searchParams.get(key);
    const needsMeetingsGrid =
      nextUrl.searchParams.get("tab") === "meetings" && LOADER_SEARCH_PARAMS.some(changed);
    return needsMeetingsGrid;
  }
  return defaultShouldRevalidate;
}

export async function action({ request, params }: Route.ActionArgs) {
  const auth = await requireAuth(request);
  if (!auth.ok) return redirectToLogin(request);
  const portalRedirect = await redirectToPortalUnlessLabMember(auth, request);
  if (portalRedirect) return portalRedirect;

  const core = await isCore(auth.user.sub, request);
  if (!core && !(await isProjectMember(auth.user.sub, params.id, request))) {
    return { error: "You don't have permission to edit this project." };
  }

  return runProjectDetailAction({
    request,
    projectId: params.id,
    userId: auth.user.sub,
    core,
    form: await request.formData(),
  });
}

export default function ProjectDetail({ loaderData }: Route.ComponentProps) {
  const {
    progress,
    project,
    teams,
    upcomingMeetings,
    projectCalendar,
    recentActivity,
    epics,
    storyPriorities,
    timelineTerms,
    tasks,
    boardOptions,
    allDomainOptions,
    plannedTerms,
    pisByTerm,
    coreMembers,
    allTermOptions,
    chartStrings,
    domainScopeGrid,
    canEdit,
    canEditScope,
    canEditAssignmentLevel,
    canViewScope,
    hasActivePartner,
    linkablePartnerOrgs,
    canViewMentorshipTab,
    currentTerm,
    collabToken,
    userName,
    currentUserId,
    presencePhotoUrl,
    presenceSubtitle,
    projectDriveScope,
    infra,
    overview,
  } = loaderData;
  const actionData = useActionData<typeof action>();
  // The action's success returns vary by intent (some redirect, infra-config
  // returns { ok }), so narrow to the error-bearing shape for the page banner.
  const actionError = actionData && "error" in actionData ? actionData.error : undefined;
  const bandHeader = useFeatureFlag("project-band-header");
  const overviewLayout = useFeatureFlag("project-overview");
  const compactTabs = useMediaQuery("(width < 40rem)");
  const detailsLabel = overviewLayout ? "Overview" : compactTabs ? "Details" : OS_TAB_LABELS.details;
  const [searchParams, setSearchParams] = useSearchParams();
  const partnerNames = project.partners.map((p) => p.org.name);
  const tabParam = searchParams.get("tab");
  // Read the param under whichever tab set is live, translating one written in
  // the other. A ?tab=mentorship deep link from a non-mentor would otherwise
  // render an empty body (valid tab, but its content branch is gated) — treat
  // it as invalid and fall back to the default.
  const resolveTab = (): Tab | OsTab => {
    const want = isOsTab(tabParam)
      ? tabParam
      : isTab(tabParam)
        ? LEGACY_TAB_TO_TAB[tabParam]
        : "progress";
    if (want === "mentorship" && !canViewMentorshipTab) return "progress";
    return want;
  };
  const tab = resolveTab();
  const settingsOpen = tabParam === "settings" && canViewScope;
  // Sub-tabs are a ?tab= param, so switching one is a navigation and
  // <ScrollRestoration> would land it at the top — you'd lose your place in the
  // page every time you looked at another tab. The tab strip stays put, so the
  // view should too; the other hubs (education, the board's own filters) pass
  // this for the same reason.
  const setTab = (next: Tab | OsTab | "settings") => {
    if (next === tab && !settingsOpen) return;
    setSearchParams(
      (prev) => {
        prev.set("tab", next);
        return prev;
      },
      { replace: true, preventScrollReset: true },
    );
  };

  const headerPeople = useMemo(() => {
    const seen = new Set<string>();
    return (teams[0]?.members ?? [])
      .filter((m) => !seen.has(m.userId) && seen.add(m.userId))
      .slice(0, 5);
  }, [teams]);

  const page = (
    // No column cap: this page fills the width its layout gutters give it, the
    // same as the task board and the partner/public views. The design's 1020px
    // figure was measured on a narrower shell than this one, and capping here
    // left every uncapped block on the page hanging past the right edge.
    <PageRowControlsScope>
    <div className={cn("flex flex-col", "gap-6")}>
      <PresenceBar className="self-end" />

      {/* Overview header — always on top, not behind a tab */}
      <ProjectHeader
        project={project}
        partnerNames={partnerNames}
        canEdit={canEdit}
        band={bandHeader}
        people={headerPeople}
      />

      <PageTabRow
        label="Project sections"
        // Keep every destination visible alongside the gear on phones. Use
        // the shared tablist, thumb, and roving focus at both sizes.
        className={compactTabs ? cn(
          "gap-x-1 [&_[data-slot=island]]:flex-1 [&_[data-slot=island]]:max-w-full [&_[data-slot=island]]:min-w-0",
          "[&_[data-slot=gear]>span]:hidden [&_[role=tablist]]:w-full",
          "[&_[role=tab]]:flex-auto [&_[role=tab]]:justify-center [&_[role=tab]]:px-1 [&_[role=tab]]:text-xs",
        ) : undefined}
        tabs={OS_TABS.filter((t) => t !== "mentorship" || canViewMentorshipTab).map((t) => ({
          label: t === "details" ? detailsLabel : OS_TAB_LABELS[t],
          icon: compactTabs ? undefined : OS_TAB_ICONS[t],
          active: !settingsOpen && tab === t,
          onClick: () => setTab(t),
        }))}
        onSettings={canViewScope ? () => setTab("settings") : undefined}
        settingsActive={settingsOpen}
      />

      {/* Page-level action errors — above the tab content so a failed save
          (e.g. the header form) is visible from any tab. The settings modal
          keeps its own inline copy. */}
      {actionError && (
        <div className="bg-destructive/10 border border-destructive/30 text-destructive text-sm rounded-md px-3 py-2">
          {actionError}
        </div>
      )}

      {!settingsOpen && (tab === "overview" || tab === "details") && (
        <div className="motion-safe:animate-fade-rise">
        {overviewLayout ? (
          <ProjectOverview
            project={project}
            teams={teams}
            canEdit={canEdit}
            canEditFinance={canEditScope}
            canManagePartners={canEditScope}
            linkablePartnerOrgs={linkablePartnerOrgs}
            domainScopeGrid={domainScopeGrid}
            plannedTerms={plannedTerms}
            pisByTerm={pisByTerm}
            coreMembers={coreMembers}
            currentTerm={currentTerm}
            chartStrings={chartStrings}
            allTermOptions={allTermOptions}
            infra={infra}
            overview={overview}
          />
        ) : (
          <OverviewTab
            // Under the os tabs the timeline is the Progress tab's own content,
            // so Project details renders without it.
            planning={null}
            showMeetings={false}
            project={project}
            teams={teams}
            upcomingMeetings={upcomingMeetings}
            recentActivity={recentActivity}
            canEdit={canEdit}
            canEditFinance={canEditScope}
            canEditAssignmentLevel={canEditAssignmentLevel}
            canManagePartners={canEditScope}
            hasActivePartner={hasActivePartner}
            linkablePartnerOrgs={linkablePartnerOrgs}
            domainScopeGrid={domainScopeGrid}
            plannedTerms={plannedTerms}
            pisByTerm={pisByTerm}
            coreMembers={coreMembers}
            currentTerm={currentTerm}
            chartStrings={chartStrings}
            allTermOptions={allTermOptions}
            infra={infra}
          />
        )}
        </div>
      )}

      {settingsOpen && (
        <div className="flex flex-col gap-6 motion-safe:animate-fade-rise">
          <h2 className="font-heading text-base font-semibold text-foreground">Project settings</h2>
          <ScopeTab
            project={project}
            allDomainOptions={allDomainOptions}
            plannedTerms={plannedTerms}
            allTermOptions={allTermOptions}
            domainScopeGrid={domainScopeGrid}
            canEdit={canEditScope}
          />
          {canEditScope && (
            <SaveAsTemplateSection projectId={project.id} projectName={project.name} />
          )}
          {canEditScope && (
            <DeleteProjectSection projectId={project.id} projectName={project.name} />
          )}
        </div>
      )}

      {/* One panel well for every tab, with a floor under it. Switching tabs
          keeps your scroll position (see setTab's preventScrollReset), but only
          while there is somewhere to keep it: a short tab used to collapse the
          document under the current offset, and the browser clamped you back to
          the top — the header scrolling itself into view again read as the page
          snapping. The floor keeps that scroll range alive.

          It was 70vh, which bought that at the price of most of a screen of
          empty card under Project details — the floor is not free space, it is
          space every tab pays for whether or not it needs it. A quarter of the
          viewport is enough to keep the scroll range alive without the page
          ending in a void. */}
      {!settingsOpen && (
      <div key={tab} className={cn("flex flex-col", "gap-6 min-h-[25vh]", "motion-safe:animate-fade-rise")}>
        {/* Progress (os): the timeline and the board are one surface — the plan
            above, the work under it — rather than two tabs you flip between to
            answer one question. */}
        {tab === "progress" && progress && (
          <ProgressTab
            data={progress}
            tasks={tasks}
            options={boardOptions}
            canEdit={canEdit}
            currentUserId={currentUserId}
            currentUserName={userName}
            timeline={{
              epics,
              terms: timelineTerms,
              storyPriorities,
            }}
          />
        )}
        {/* Drive (os): the project's files and collab-doc pages in the shared
            DriveBrowser, embedded and scoped to this project. */}
        {tab === "drive" && (
          <ProjectDriveTab
            projectId={project.id}
            projectDriveScope={projectDriveScope}
            canEdit={canEdit}
            hasActivePartner={hasActivePartner}
            receiverViewer={{ isCore: canEditScope, isProjectMember: canEdit }}
          />
        )}

        {tab === "mentorship" && canViewMentorshipTab && (
          <ProjectMentorshipTab
            projectId={project.id}
            currentTermId={currentTerm?.id ?? null}
            currentTermCode={currentTerm?.code ?? null}
            canOpenStaffing={canViewScope}
          />
        )}
      </div>
      )}
    </div>
    </PageRowControlsScope>
  );

  return collabToken ? (
    <PresenceProvider
      pageId={`project:${project.id}`}
      token={collabToken}
      userName={userName}
      userId={currentUserId}
      photoUrl={presencePhotoUrl}
      subtitle={presenceSubtitle}
    >
      {page}
    </PresenceProvider>
  ) : (
    page
  );
}
