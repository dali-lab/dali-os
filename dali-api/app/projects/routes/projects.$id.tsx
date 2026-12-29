import { useTabHref } from "~/hooks/useTabHref";
import { Notice } from "~/components/ui/Notice";
import { useMemo } from "react";
import { Settings } from "lucide-react";
import { PageBarMenuItems } from "~/components/shell/page-bar-slot";
import { useActionData, useSearchParams, type ShouldRevalidateFunctionArgs } from "react-router";
import { PageRowControlsScope, PageTabRow } from "~/components/os-page";
import { PresenceProvider } from "~/components/collab/PresenceProvider";
import { PresenceBar } from "~/components/collab/PresenceBar";
import type { Route } from "./+types/projects.$id";
import { requireAuth, redirectToPortalUnlessLabMember } from "~/lib/auth";
import { redirectToLogin } from "~/lib/login-next";
import { ProjectViewSwitch } from "../components/ProjectViewSwitch";
import { ProjectIcon } from "~/components/ProjectIcon";
import { isCore, isProjectMember } from "~/lib/roles";
import { ProjectMentorshipTab } from "~/mentorship/components/ProjectMentorshipTab";
import { PROJECT_TABS, boardLinkOnProgress, parseProjectTab } from "../lib/project-tabs";
import { buildComingUp, buildSprintPulse } from "../lib/overview";
import { loadProjectDetail } from "../lib/project-detail.server";
import { runProjectDetailAction } from "../lib/project-detail-actions.server";
import { PROJECT_TAB_ICONS, PROJECT_TAB_LABELS } from "~/projects/components/detail/constants";
import { ProjectHeader } from "~/projects/components/detail/ProjectHeader";
import { DeleteProjectSection, SaveAsTemplateSection, ScopeTab } from "~/projects/components/detail/ProjectSettings";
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
    return needsMeetingsGrid || boardLinkOnProgress(nextUrl) !== null;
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
    recentActivity,
    epics,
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
  const [searchParams] = useSearchParams();
  const partnerNames = project.partners.map((p) => p.org.name);
  const tabParam = searchParams.get("tab");
  const wanted = parseProjectTab(tabParam);
  const tab = wanted === "mentorship" && !canViewMentorshipTab ? "overview" : wanted;
  const settingsOpen = tabParam === "settings" && canViewScope;
  const { tabHref, openTab } = useTabHref();

  const pulse = useMemo(() => progress && buildSprintPulse(tasks, progress, currentUserId), [tasks, progress, currentUserId]);
  const comingUp = useMemo(
    () =>
      progress
        ? buildComingUp({
            projectId: project.id,
            meetings: upcomingMeetings,
            epics: boardOptions.epics,
            epicStatus: progress.rollups.epics,
            todayMs: progress.todayMs,
          })
        : [],
    [project.id, progress, upcomingMeetings, boardOptions.epics],
  );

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
    <PageBarMenuItems
      items={[canViewScope && { group: "contents", key: "settings", label: "Settings", icon: Settings, onSelect: () => openTab("settings") }]}
    />
    <div className="flex flex-col gap-6">
      <PresenceBar className="self-end" />

      {/* Overview header — always on top, not behind a tab */}
      <ProjectHeader
        project={project}
        partnerNames={partnerNames}
        canEdit={canEdit}
        people={headerPeople}
      />

      <PageTabRow
        label="Project sections"
        className="max-sm:[&_[data-slot=tabs]_svg]:hidden"
        tabs={PROJECT_TABS.filter((t) => t !== "mentorship" || canViewMentorshipTab).map((t) => ({
          label: PROJECT_TAB_LABELS[t],
          icon: PROJECT_TAB_ICONS[t],
          active: !settingsOpen && tab === t,
          href: tabHref(t),
        }))}
        settings={canViewScope && { active: settingsOpen, href: tabHref("settings") }}
      />

      {/* Page-level action errors — above the tab content so a failed save
          (e.g. the header form) is visible from any tab. The settings modal
          keeps its own inline copy. */}
      {actionError && (
        <Notice tone="danger">
          {actionError}
        </Notice>
      )}

      {settingsOpen && (
        <div className="flex flex-col gap-6">
          <h2 className="sr-only">Project settings</h2>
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
          keeps your scroll position (see Tabs), but only
          while there is somewhere to keep it: a short tab used to collapse the
          document under the current offset, and the browser clamped you back to
          the top — the header scrolling itself into view again read as the page
          snapping. The floor keeps that scroll range alive.
 */}
      {!settingsOpen && (
      <div key={tab} className="flex min-h-[25vh] flex-col gap-6">
        {tab === "overview" && (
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
            pulse={pulse}
            comingUp={comingUp}
            recentActivity={recentActivity}
            currentUserId={currentUserId}
          />
        )}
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
