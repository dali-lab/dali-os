import { useState } from "react";
import { Link, useNavigate, useActionData, useSearchParams, useSubmit } from "react-router";
import { BookOpen, ClipboardList, Eye, GraduationCap, LockKeyhole, Settings, Trash2 } from "lucide-react";
import { PageTabRow } from "~/components/os-page";
import { PageBarMenuItems, usePageBarSlot } from "~/components/shell/page-bar-slot";
import { Button, buttonClasses } from "~/components/ui/Button";
import { useDialog } from "~/components/ui/dialog";
import { Notice } from "~/components/ui/Notice";
import { quoted } from "~/lib/confirm-copy";
import { formatDateShort } from "~/lib/display";
import { CourseDiscussions, CoursePeople, TAB_ICONS } from "~/education/components/CourseHub";
import { CourseHeader } from "~/education/components/course/CourseHeader";
import type { ManageOfferingData } from "~/education/lib/manage-offering.server";
import type { CourseHeaderData } from "~/education/lib/offering-page.server";
import { issuesCertificates } from "~/education/lib/offering-type";
import {
  closeOutCopy,
  COURSE_TAB_LABELS,
  courseStatusWord,
  manageCoursePath,
  offeringStage,
  resolveCourseTab,
  setupItemsLeft,
  startCourseConfirm,
  unpublishConfirm,
  type CourseTab,
} from "~/education/lib/studio-model";
import { ApplicationsTab } from "./ApplicationsTab";
import { CourseStageBar } from "./CourseStageBar";
import { CurriculumTab } from "./CurriculumTab";
import { buildSetupItems, OverviewTab } from "./OverviewTab";
import { SessionsTab } from "./SessionsTab";
import { SettingsTab } from "./SettingsTab";
import { WrapUpTab } from "./WrapUpTab";

const ICONS = {
  ...TAB_ICONS,
  curriculum: BookOpen,
  applications: ClipboardList,
  "wrap-up": GraduationCap,
} as const;

const TABS = Object.keys(ICONS) as (keyof typeof ICONS)[];

type CourseActionData = {
  error?: string;
  closeOut?: { issued: number; alreadyIssued: number; ineligible: number };
  reopened?: boolean;
  bulkApprove?: { approved: number; skipped: number };
};

const people = (n: number) => `${n} ${n === 1 ? "person" : "people"}`;

function resultLine(result: CourseActionData, certificates: boolean): string | null {
  if (result.closeOut) {
    const { issued, alreadyIssued, ineligible } = result.closeOut;
    if (!certificates) return "Closed out.";
    return [
      `Closed out. ${issued} ${issued === 1 ? "certificate" : "certificates"} sent.`,
      alreadyIssued > 0 && `${people(alreadyIssued)} already had one.`,
      ineligible > 0 && `${people(ineligible)} didn't attend enough.`,
    ]
      .filter(Boolean)
      .join(" ");
  }
  if (result.reopened) return "Reopened. You can edit the course again.";
  if (result.bulkApprove) {
    const { approved, skipped } = result.bulkApprove;
    return `Accepted ${people(approved)}.${skipped > 0 ? ` ${people(skipped)} still in review, because the course is full.` : ""}`;
  }
  return null;
}

/** The course as the people who run it see it. */
export function ManageCourse({
  course,
  data,
  ownPlace = false,
}: {
  course: CourseHeaderData;
  data: ManageOfferingData;
  /** They have a sign-up of their own, so the bare address is their student page. */
  ownPlace?: boolean;
}) {
  const { offering, applications, attendanceMatrix, isCore } = data;
  const base = `/education/${offering.id}`;
  const [searchParams] = useSearchParams();
  const navigate = useNavigate();
  const submit = useSubmit();
  const { confirm } = useDialog();
  const inPageBar = usePageBarSlot();
  const [describedId, setDescribedId] = useState<string | null>(null);
  const result = useActionData<CourseActionData>();
  const tab = resolveCourseTab(searchParams.get("tab"));
  const href = (t: CourseTab) => {
    const search = t === "overview" ? "" : `?tab=${t}`;
    return ownPlace ? manageCoursePath(offering.id, search) : `${base}${search}`;
  };

  const stage = offeringStage(offering);
  const items = buildSetupItems(data);
  const certificates = issuesCertificates(offering.type);
  const closeOut = closeOutCopy({
    type: offering.type,
    hasEnded: offering.endsAt != null && new Date(offering.endsAt).getTime() < Date.now(),
    runsUntil: offering.endsAt ? formatDateShort(offering.endsAt) : null,
  });
  const ask = async (options: Parameters<typeof confirm>[0], fields: Record<string, string>) => {
    if (await confirm(options)) void submit(fields, { method: "post" });
  };
  const message = result && resultLine(result, certificates);

  const counts: Partial<Record<CourseTab, number>> = {
    discussions: data.threads.length,
    people: attendanceMatrix.students.length,
    applications: applications.filter((a) => a.status === "Submitted").length,
  };

  const now = new Date();
  const opensNow = new Date(offering.registrationOpensAt) <= now && now < new Date(offering.registrationClosesAt);
  const nextStep =
    stage === "Draft" ? (
      <Button
        disabledReason={setupItemsLeft(items) > 0 && "Finish the required steps below first."}
        onClick={() => submit({ intent: "set-status", status: "Published" }, { method: "post" })}
      >
        {opensNow ? "Open sign-up" : "Publish"}
      </Button>
    ) : courseStatusWord(offering) === "Open for sign-up" ? (
      <Button onClick={() => ask(startCourseConfirm, { intent: "close-sign-up" })}>Start course</Button>
    ) : stage === "Ended" ? (
      <Button onClick={() => navigate(href("wrap-up"))}>Close out</Button>
    ) : stage === "Closed out" ? (
      <Button variant="secondary" onClick={() => ask(closeOut.reopen, { intent: "reopen-offering" })}>
        Reopen
      </Button>
    ) : null;

  const pageLink = ownPlace ? (
    <Link to={base} className={buttonClasses("secondary")}>
      Your course page
    </Link>
  ) : (
    courseStatusWord(offering) === "Open for sign-up" && (
      <Link to={`${base}?as=applicant`} className={buttonClasses("secondary")}>
        Sign-up page
      </Link>
    )
  );
  const canUnpublish = stage === "Open for sign-up" || stage === "Running";
  const unpublish = () => void ask(unpublishConfirm(offering.type), { intent: "set-status", status: "Draft" });

  return (
    <div className="flex flex-col gap-6">
      <PageBarMenuItems
        items={[
          { group: "place", key: "student-view", label: ownPlace ? "Your course page" : "Student view", icon: Eye, to: ownPlace ? base : `${base}?as=student` },
          { group: "place", key: "settings", label: "Settings", icon: Settings, to: href("settings") },
          canUnpublish && {
            group: "end",
            key: "unpublish",
            label: "Unpublish",
            icon: LockKeyhole,
            safety: "asks",
            onSelect: unpublish,
          },
          isCore &&
            offering.status === "Draft" &&
            applications.length === 0 && {
              group: "end",
              key: "delete-draft",
              label: "Delete draft",
              icon: Trash2,
              safety: "asks",
              destructive: true,
              onSelect: () =>
                void ask(
                  {
                    title: `Delete the draft of ${quoted(offering.title, "this course")}?`,
                    description: "This can't be undone.",
                    confirmLabel: "Delete",
                    tone: "destructive",
                  },
                  { intent: "delete-offering" },
                ),
            },
        ]}
      />
      <CourseHeader
        course={course}
        manager
        action={
          (pageLink || !inPageBar) && (
            <div className="flex flex-wrap items-center gap-2">
              {pageLink}
              {!inPageBar && !ownPlace && (
                <Link to={`${base}?as=student`} className={buttonClasses("secondary")}>
                  Student view
                </Link>
              )}
              {!inPageBar && canUnpublish && (
                <Button variant="secondary" onClick={unpublish}>
                  Unpublish
                </Button>
              )}
            </div>
          )
        }
      />
      {tab === "overview" && <CourseStageBar stage={stage} action={nextStep} />}
      <PageTabRow
        label="Course"
        tabs={TABS.map((t) => ({
          label: COURSE_TAB_LABELS[t],
          icon: ICONS[t],
          active: tab === t,
          count: counts[t] || undefined,
          href: href(t),
        }))}
        settings={{ active: tab === "settings", href: href("settings") }}
      />

      {result?.error && <Notice tone="danger">{result.error}</Notice>}
      {message && <Notice tone="success">{message}</Notice>}

      {tab === "overview" && <OverviewTab data={data} items={items} href={href} described={describedId === offering.id} onDescribe={() => setDescribedId(offering.id)} />}
      {tab === "sessions" && <SessionsTab data={data} />}
      {tab === "discussions" && (
        <CourseDiscussions
          announcements={data.announcements}
          threads={data.threads}
          currentUserId={data.currentUserId}
          isManager
          canAnnounce
        />
      )}
      {tab === "people" && (
        <CoursePeople
          instructors={offering.instructors.map((i) => ({ id: i.userId, name: i.name, photoUrl: i.photoUrl }))}
          classmates={attendanceMatrix.students.map((s) => ({ id: s.applicationId, name: s.name, photoUrl: null }))}
        />
      )}
      {tab === "curriculum" && <CurriculumTab data={data} />}
      {tab === "applications" && (
        <ApplicationsTab applications={applications} hasCertificates={certificates} seatsLeft={offering.capacity - offering.approvedCount} />
      )}
      {tab === "wrap-up" && <WrapUpTab data={data} copy={closeOut} />}
      {tab === "settings" && <SettingsTab data={data} />}
    </div>
  );
}
