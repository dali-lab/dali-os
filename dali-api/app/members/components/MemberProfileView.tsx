import { useEffect, useRef, useState } from "react";
import { Link, useLocation, useNavigate, useSearchParams } from "react-router";
import { Activity, Heart, MessageSquare, User as ProfileTabIcon } from "lucide-react";
import { ReportCorrection, RolesSection } from "~/components/alumni-onboarding/RolesSection";
import { PresenceBar } from "~/components/collab/PresenceBar";
import { PresenceProvider } from "~/components/collab/PresenceProvider";
import { PageTabRow } from "~/components/os-page";
import { useAvatarStatus } from "~/components/presence/PresenceStatusProvider";
import { SectionHeading } from "~/components/SectionHeading";
import { Button } from "~/components/ui/Button";
import { Notice } from "~/components/ui/Notice";
import { useTabHref } from "~/hooks/useTabHref";
import { cn } from "~/lib/cn";
import { formatLastActive } from "~/lib/presence";
import type { HistoryEvent } from "~/members/lib/activity-history";
import type { ProfilePageData } from "~/members/lib/profile-page.server";
import { isBirthdayToday, isNewMember } from "~/members/lib/warmth";
import { AchievementsBlock } from "./AchievementsBlock";
import { AlumniDetailsCard } from "./AlumniDetailsCard";
import { DomainsCard } from "./DomainsCard";
import { PixelBoardLink } from "./PixelBoardLink";
import { PixelCharacter } from "./PixelCharacter";
import { PixelLinks } from "./PixelLinks";
import { AboutEditor, SublineEditor } from "./ProfileAboutEditor";
import { HistoryTimeline, StandingCard } from "./ProfileActivity";
import { ProfileIdCard } from "./ProfileIdCard";
import { ProfileLevelEditor } from "./ProfileLevelEditor";
import { ProfileMentorshipTab } from "./ProfileMentorship";
import { ProfileRequestButtons } from "./ProfileRequestButtons";
import { CARD_PRESSABLE, PROFILE_CARD } from "./profile-styles";
import { RequestHistory } from "./RequestHistory";
import { useCardSave } from "./useCardSave";
import { WalletPassRow } from "./WalletPassRow";
import { BirthdayBadge, NewBadge } from "./WarmthBadges";
import { WorkExperienceCard } from "./WorkExperienceCard";

const TABS = ["profile", "activity", "mentorship"] as const;
type Tab = (typeof TABS)[number];

const TAB_ICONS = { profile: ProfileTabIcon, activity: Activity, mentorship: Heart } as const;

const TAB_LABELS: Record<Tab, string> = {
  profile: "Profile",
  activity: "Activity",
  mentorship: "Mentorship",
};

function isTab(x: string | null): x is Tab {
  return (TABS as readonly string[]).includes(x ?? "");
}

export function MemberProfileView({ data, actionError }: { data: ProfilePageData; actionError?: string | null }) {
  const { member, isSelf, canEdit, canManageEligibility, collabToken, mentorship } = data;

  const [searchParams] = useSearchParams();
  const tabParam = searchParams.get("tab");
  const wantTab = isTab(tabParam) ? tabParam : "profile";
  const tab: Tab = wantTab === "mentorship" && !mentorship ? "profile" : wantTab;
  const { tabHref } = useTabHref();

  // An effect, not the tab resolution above: the server never sees a hash, so
  // reading it during render would mismatch on hydration.
  const location = useLocation();
  const navigate = useNavigate();
  useEffect(() => {
    if (location.hash === "#project-assignments" && tab !== "activity") {
      const next = new URLSearchParams(location.search);
      next.set("tab", "activity");
      void navigate({ search: `?${next}`, hash: location.hash }, { replace: true, preventScrollReset: true });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [location.hash]);

  const page = (
    <div className="flex flex-col gap-3">
      <PresenceBar className="self-end" />
      <div className="grid grid-cols-[minmax(0,1fr)] items-start gap-6 lg:grid-cols-[280px_minmax(0,1fr)] 2xl:grid-cols-[320px_minmax(0,1fr)]">
        <IdCardColumn data={data} />

        <div className="flex min-w-0 flex-col gap-4">
          <PageTabRow
            label="Profile sections"
            tabs={TABS.filter((t) => t !== "mentorship" || mentorship).map((t) => ({
              label: TAB_LABELS[t],
              icon: TAB_ICONS[t],
              active: tab === t,
              href: tabHref(t),
            }))}
          />

          {actionError && <Notice tone="danger">{actionError}</Notice>}

          {/* A floor under a short tab, so switching doesn't collapse the page under the scroll. */}
          <div className="flex min-h-[25vh] flex-col gap-4">
            {tab === "profile" && (
              <>
                <div className="grid grid-cols-1 items-start gap-4 xl:grid-cols-[minmax(0,1.6fr)_minmax(0,1fr)] xl:[&>:only-child]:col-span-2">
                  <WorkExperienceCard
                    memberId={member.id}
                    experiences={member.workExperiences}
                    canEdit={canEdit}
                    isSelf={isSelf}
                    resume={data.resume}
                  />
                  <DomainsCard
                    memberName={`${member.firstName} ${member.lastName}`}
                    levelUpRequest={data.levelUpRequest}
                    roleLabels={data.roleLabels}
                    eligibilities={member.domainEligibilities}
                    allDomains={data.allDomains}
                    canManage={canManageEligibility}
                    isSelf={isSelf}
                    allowedLevels={data.allowedLevels}
                  />
                </div>
                {data.hasAlumniView && <AlumniDetailsCard member={member} openTo={data.openTo} canEdit={canEdit} />}
                <AchievementsBlock achievements={data.achievements} showLocked={isSelf || canManageEligibility} />
              </>
            )}

            {tab === "activity" && <ActivityTab data={data} />}

            {tab === "mentorship" && mentorship && (
              <ProfileMentorshipTab
                data={mentorship}
                memberId={member.id}
                memberFirstName={member.firstName}
                collabToken={collabToken}
                userName={data.presenceUserName}
              />
            )}
          </div>
        </div>
      </div>
    </div>
  );

  return collabToken ? (
    <PresenceProvider
      pageId={`member:${member.id}`}
      token={collabToken}
      userName={data.presenceUserName}
      userId={data.currentUserId}
      photoUrl={data.presencePhotoUrl}
      subtitle={data.presenceSubtitle}
    >
      {page}
    </PresenceProvider>
  ) : (
    page
  );
}

function IdCardColumn({ data }: { data: ProfilePageData }) {
  const { member, isSelf, canEdit, requests, openTo, pixelCharacter } = data;
  const save = useCardSave();
  const editing = save.editing && canEdit;

  const presence = useAvatarStatus(member.id);
  const now = new Date();
  const presenceLabel =
    presence?.state === "active"
      ? "Active now"
      : presence?.lastActiveAt
        ? formatLastActive(new Date(presence.lastActiveAt), now)
        : null;
  const showNew =
    !data.hasAlumniView &&
    isNewMember(
      { onboardedAt: member.onboardedAt ? new Date(member.onboardedAt) : null, createdAt: new Date(member.createdAt) },
      now,
    );
  const showBirthday = !!member.birthday && isBirthdayToday(new Date(member.birthday), now);
  const canAsk = !isSelf && (openTo.coffeeChats || openTo.resumeReviews || data.hasPixelBoard);

  return (
    <ProfileIdCard
      member={member}
      photoUrlResolved={data.photoUrlResolved}
      canEdit={canEdit}
      isSelf={isSelf}
      isStaff={data.isStaff}
      hasAlumniView={data.hasAlumniView}
      groups={data.canSeeGroups ? data.groups : []}
      badges={
        (showNew || showBirthday) && (
          <>
            {showNew && <NewBadge />}
            {showBirthday && <BirthdayBadge />}
          </>
        )
      }
      presenceState={presence?.state ?? null}
      presenceLabel={presenceLabel}
      presencePending={presence === undefined}
      onEditProfile={canEdit ? () => save.setEditing(true) : undefined}
      editor={editing ? <AboutEditor member={member} save={save} /> : undefined}
      sublineEditor={editing ? <SublineEditor member={member} /> : undefined}
      editorActions={
        <>
          <Button variant="secondary" onClick={() => save.setEditing(false)}>
            Cancel
          </Button>
          <Button onClick={save.save} pending={save.busy}>
            Save
          </Button>
        </>
      }
      character={
        pixelCharacter && (
          <div className="flex flex-wrap items-center gap-3 lg:flex-nowrap">
            <PixelCharacter config={pixelCharacter} name={member.firstName} />
            {isSelf && <PixelLinks />}
          </div>
        )
      }
      requests={!isSelf && requests.history.length > 0 && <RequestHistory entries={requests.history} firstName={member.firstName} />}
      pass={!isSelf && data.canRevokeWalletPass && <WalletPassRow />}
      actions={
        canAsk && (
          <div className="flex flex-wrap items-start gap-2">
            <ProfileRequestButtons isSelf={isSelf} openTo={openTo} firstName={member.firstName} requests={requests} />
            <PixelBoardLink memberId={member.id} hasPixelBoard={data.hasPixelBoard} isSelf={isSelf} />
          </div>
        )
      }
    />
  );
}

/** True for a moment after the page is opened at `hash`, and scrolls its element into view. */
function useHashHighlight(hash: string) {
  const location = useLocation();
  const ref = useRef<HTMLDivElement>(null);
  const [highlight, setHighlight] = useState(false);
  useEffect(() => {
    const el = ref.current;
    if (location.hash !== hash || !el) return;
    const raf = requestAnimationFrame(() => el.scrollIntoView({ behavior: "smooth", block: "start" }));
    setHighlight(true);
    const t = setTimeout(() => setHighlight(false), 2000);
    return () => {
      cancelAnimationFrame(raf);
      clearTimeout(t);
    };
  }, [location.hash, hash]);
  return { ref, highlight };
}

function ActivityTab({ data }: { data: ProfilePageData }) {
  const { isSelf, pendingReviews, compliance, rolesView } = data;
  const { ref, highlight } = useHashHighlight("#project-assignments");
  const editable = new Map(data.editableAssignments.map((a) => [a.id, a]));
  const levelEditor = (e: HistoryEvent) => {
    const assignment = e.assignmentId ? editable.get(e.assignmentId) : undefined;
    return assignment ? <ProfileLevelEditor assignment={assignment} /> : null;
  };

  return (
    <>
      {pendingReviews > 0 && (
        <Link
          to="/hiring?view=reviews"
          className={cn(
            "flex items-center gap-2 rounded-os-card border border-border bg-card px-5 py-3 text-sm text-foreground hover:bg-muted",
            CARD_PRESSABLE,
          )}
        >
          <MessageSquare className="size-icon text-muted-foreground" aria-hidden />
          {`${pendingReviews} review${pendingReviews === 1 ? "" : "s"} in progress`}
        </Link>
      )}

      {rolesView && (
        <section id="alumni-roles" className={PROFILE_CARD}>
          <SectionHeading title="Roles" />
          <RolesSection roles={rolesView} />
          <ReportCorrection />
        </section>
      )}

      <div className="grid grid-cols-1 items-start gap-4 xl:grid-cols-2 xl:[&>:only-child]:col-span-2">
        {compliance && <StandingCard compliance={compliance} isSelf={isSelf} termCode={data.termCode} />}
        <div
          id="project-assignments"
          ref={ref}
          className={cn(
            "rounded-os-card transition-shadow",
            highlight && "ring-2 ring-os-accent-ink ring-offset-2 ring-offset-background",
          )}
        >
          <HistoryTimeline groups={data.history} renderTrailing={levelEditor} />
        </div>
      </div>
    </>
  );
}
