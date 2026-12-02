import { prisma } from "~/lib/db.server";
import { currentTerm } from "~/lib/roles";
import { resolveProjectCover } from "~/projects/lib/project-cover.server";
import { resolvePhotoUrl } from "~/lib/photo";
import { getDownloadUrl } from "~/lib/s3.server";
import { downloadFileName } from "~/lib/file-download-name";
import { fullName } from "~/lib/display";
import { buildTimelineEpics } from "~/projects/lib/timeline-epics";
import { loadPartnerProgress } from "~/partners/lib/partner-progress.server";
import type { PartnerProgress } from "~/projects/progress/timeline/this-week";
import {
  listPartnerProjectMeetings,
  listPartnerMeetingRequests,
  type PartnerMeetingGroups,
  type PartnerMeetingRequestSummary,
} from "~/partners/lib/partner-meetings.server";
import { listShowOnProjectsMilestones } from "~/core/lib/milestones.server";
import { defaultReturnTerm, hasOpenReturn } from "~/partners/lib/partner-returns.server";
import { loadSurveyForm } from "~/partners/lib/partner-survey.server";
import { projectContextLine } from "~/partners/lib/partner-project-status";
import { currentCardTerm } from "~/partners/lib/partner-home";
import type { Question } from "~/types";
import type {
  TimelineEpic,
  TimelineTerm,
} from "~/projects/components/EpicsTimeline";
import type { EditableEpic } from "~/projects/components/EpicSprintManager";

// Which of the account's orgs holds the active partnership with this project —
// used to surface the correct partnerSince date. Lives here (a .server helper)
// so the rendering route never imports ~/lib/db.server directly (see the client-bundle
// leak guard). Returns null when none matches; access is checked separately.
export async function resolvePartnerProjectOrgId(
  projectId: string,
  orgIds: string[],
): Promise<string | null> {
  if (orgIds.length === 0) return null;
  const link = await prisma.projectPartner.findFirst({
    where: { projectId, partnerOrgId: { in: orgIds } },
    select: { partnerOrgId: true },
    orderBy: { startedAt: "asc" },
  });
  return link?.partnerOrgId ?? null;
}

// One shelf of the partner's Drive: collab-doc pages and uploaded files
// together, the way the project hub's own Drive block reads.
export type PartnerDriveDoc = {
  id: string;
  title: string;
  iconEmoji: string | null;
  updatedAt: string;
};

// Partner-visible file uploads, each with a short-lived signed download URL
// resolved server-side — the partner never sees a file id or an API surface.
export type PartnerDriveFile = {
  id: string;
  title: string;
  fileName: string | null;
  sizeBytes: number | null;
  contentType: string | null;
  /** Serves the file as stored, for the preview modal. */
  downloadUrl: string | null;
  /** Saves the file under its title. */
  saveUrl: string | null;
};

export type PartnerDriveFolder = {
  id: string;
  title: string;
  docs: PartnerDriveDoc[];
  files: PartnerDriveFile[];
};

export type PartnerDrive = {
  // Folders holding at least one shared item, in tree order. A folder is never
  // listed for its own sake — it appears because something inside it was
  // shared, and it shows only the shared items in it.
  folders: PartnerDriveFolder[];
  docs: PartnerDriveDoc[];
  files: PartnerDriveFile[];
};

export type PartnerPerson = { name: string; email: string | null; photoUrl: string | null };

// Present only on the partner portal page of a project that has wrapped up.
export type PartnerWrapUp = {
  projectPartnerId: string;
  returnTerm: { id: string; code: string } | null;
  returnOpen: boolean;
  // Set while the survey was sent and not yet answered.
  survey: { questions: Question[]; description: unknown; versionUpdatedAt: string } | null;
};

export type PartnerProjectViewData = {
  project: {
    id: string;
    name: string;
    iconEmoji: string | null;
    description: string | null;
    imageUrl: string | null;
    terms: string[];
  };
  contextLine: string | null;
  wrappedUp: boolean;
  // Null unless the team marked the build link as visible to partners.
  deploymentUrl: string | null;
  // Current-term assignments in the PM domain; the PI stands in when there are none.
  managers: PartnerPerson[];
  daliContact: PartnerPerson | null;
  wrapUp: PartnerWrapUp | null;
  partnerSince: string | null;
  currentTermCode: string | null;
  team: { name: string; domains: string[]; photoUrl: string | null }[];
  // The same bars the project hub's planning timeline draws, built by the same
  // resolver — minus the task level, which the partner hub hides. Every
  // non-cancelled epic, in position order.
  timelineEpics: TimelineEpic[];
  timelineTerms: TimelineTerm[];
  // The same epics again, in the shape the project hub's detail modal reads —
  // clicking a bar opens that modal here too, read-only. Deliberately thinner
  // than the hub's copy: see toEditableEpic.
  editableEpics: EditableEpic[];
  drive: PartnerDrive;
  // Scheduling (specs/partner-crm.md §6): this project's meetings the contact
  // is invited to, plus its pending/declined meeting requests.
  // Empty when the caller has no contact (the in-app member preview).
  meetings: PartnerMeetingGroups;
  pendingMeetingRequests: PartnerMeetingRequestSummary[];
  declinedMeetingRequests: PartnerMeetingRequestSummary[];
  // Counts, rollups and the this-week summary behind the product-tracking
  // roadmap. Null with the flag off, so the payload gains one field and nothing
  // else changes.
  progress: PartnerProgress | null;
};

// The whole partner read-surface for a project: the planning timeline, roster,
// and the shared Drive. Shared by the real partner portal
// (partner.projects.$id.tsx, scoped to the signed-in partner's org)
// and the in-app preview any signed-in member can open from the project page
// (projects.$id.partner-view.tsx, which has no partnerOrgId of its own —
// pass null and partnerSince comes back null).
export async function loadPartnerProjectView(
  projectId: string,
  partnerOrgId: string | null,
  /** The signed-in partner's contact (for the Meetings section). Null for the
   *  in-app member preview, which has no contact of its own. */
  contact: { email: string } | null = null,
  options: { productTracking?: boolean; viewerUserId?: string } = {},
): Promise<PartnerProjectViewData | null> {
  // Every select below is deliberately minimal — this is the whole partner
  // read-surface for a project. No assignees on tasks, no levels on the
  // roster, nothing from unshared pages.
  const project = await prisma.project.findUnique({
    where: { id: projectId },
    select: {
      id: true,
      name: true,
      iconEmoji: true,
      description: true,
      status: true,
      imageUrl: true,
      deploymentUrl: true,
      deploymentUrlPartnerVisible: true,
      projectTerms: {
        select: {
          termId: true,
          pi: { select: { firstName: true, lastName: true, daliEmail: true, photoUrl: true } },
          term: {
            select: { code: true, sortKey: true, startDate: true, endDate: true },
          },
        },
      },
    },
  });
  if (!project) return null;

  const current = await currentTerm();

  const [
    partnership,
    assignments,
    epicsRaw,
    storyTaskRows,
    pageRows,
    sharedFileRows,
    meetings,
    meetingRequests,
  ] = await Promise.all([
      partnerOrgId
        ? prisma.projectPartner.findFirst({
            where: { projectId: project.id, partnerOrgId },
            select: { id: true, startedAt: true, endedAt: true, surveySentAt: true, surveySubmissionId: true },
          })
        : Promise.resolve(null),
      current
        ? prisma.projectAssignment.findMany({
            where: { projectId: project.id, termId: current.id },
            select: {
              user: {
                select: {
                  id: true,
                  firstName: true,
                  lastName: true,
                  photoUrl: true,
                  daliEmail: true,
                },
              },
              domain: { select: { name: true, code: true } },
            },
          })
        : Promise.resolve([]),
      // Cancelled epics are dropped work — partners never see them. Stories
      // come along because they're the timeline's second level of bars.
      prisma.epic.findMany({
        where: { projectId: project.id, status: { not: "Cancelled" } },
        orderBy: { position: "asc" },
        select: {
          id: true,
          title: true,
          description: true,
          status: true,
          startsAt: true,
          endsAt: true,
          stories: {
            orderBy: { position: "asc" },
            select: {
              id: true,
              title: true,
              notes: true,
              status: true,
              startsAt: true,
              endsAt: true,
            },
          },
        },
      }),
      // Dates only. Tasks never reach the partner — they're read here because a
      // story with no dates of its own is placed by the tasks under it, and a
      // partner's story bar has to land where the internal timeline puts it.
      prisma.task.findMany({
        where: { projectId: project.id, archivedAt: null, storyId: { not: null } },
        select: { id: true, storyId: true, startsAt: true, dueAt: true },
      }),
      // Shared docs, plus every folder — folders carry no partnerVisible flag
      // of their own, so which ones a partner sees falls out of what's in them
      // (filtered below).
      prisma.page.findMany({
        where: {
          workspaceType: "Project",
          workspaceId: project.id,
          archivedAt: null,
          OR: [{ partnerVisible: true }, { kind: "Folder" }],
        },
        orderBy: { position: "asc" },
        select: {
          id: true,
          title: true,
          kind: true,
          parentPageId: true,
          partnerVisible: true,
          iconEmoji: true,
          updatedAt: true,
        },
      }),
      prisma.projectFile.findMany({
        where: {
          projectId: project.id,
          archivedAt: null,
          partnerVisible: true,
        },
        orderBy: { createdAt: "asc" },
        select: {
          id: true,
          title: true,
          folderPageId: true,
          currentVersion: {
            select: { fileName: true, sizeBytes: true, s3Key: true, contentType: true },
          },
        },
      }),
      contact
        ? listPartnerProjectMeetings({ projectId: project.id, contactEmail: contact.email })
        : Promise.resolve<PartnerMeetingGroups>({ upcoming: [], past: [] }),
      listPartnerMeetingRequests({ projectId: project.id }),
    ]);

  // The same span resolution the project hub runs, with the task level left
  // empty: partners see what's being built and when, not who is on which card.
  const timelineEpics = buildTimelineEpics({
    epics: epicsRaw,
    tasks: storyTaskRows,
    includeTasks: false,
  });

  // What the read-only detail modal actually renders, and nothing else. The
  // modal shows an epic's status, dates, plain-text description and the *names*
  // of its stories; it never renders a story's success metric, acceptance
  // criteria, category, priority or dependency edges, so those don't travel to
  // a partner's browser just to satisfy the shape. `notes` does, because the
  // "still needs its details" dot is derived from it.
  //
  // descriptionDocId is dropped for the same reason: the collab room behind an
  // epic description isn't shared with partners, and passing the id would only
  // buy them a "Sign in again to see the description" they can never satisfy.
  const editableEpics: EditableEpic[] = epicsRaw.map((e) => ({
    id: e.id,
    title: e.title,
    description: e.description,
    status: e.status,
    startsAt: e.startsAt?.toISOString() ?? null,
    endsAt: e.endsAt?.toISOString() ?? null,
    descriptionDocId: null,
    // The hub shows the shape of the work, not its planning edges.
    dependsOn: [],
    stories: e.stories.map((st) => ({
      id: st.id,
      title: st.title,
      notes: st.notes,
      status: st.status,
      startsAt: st.startsAt?.toISOString() ?? null,
      endsAt: st.endsAt?.toISOString() ?? null,
      dependsOn: [],
      successMetric: null,
      acceptanceCriteria: null,
      category: null,
      priority: null,
    })),
  }));

  // Term spans anchor the fixed one-week sprint grid and label its bands.
  const timelineTerms: TimelineTerm[] = [...project.projectTerms]
    .sort((a, b) => a.term.sortKey - b.term.sortKey)
    .map((t) => ({
      code: t.term.code,
      startsAt: t.term.startDate.toISOString(),
      endsAt: t.term.endDate.toISOString(),
    }));

  // Dedupe the roster: one row per person, domains joined.
  const roster = new Map<
    string,
    { name: string; domains: Set<string>; photoUrl: string | null }
  >();
  for (const a of assignments) {
    const entry = roster.get(a.user.id) ?? {
      name: fullName(a.user),
      domains: new Set<string>(),
      photoUrl: a.user.photoUrl,
    };
    entry.domains.add(a.domain.name);
    roster.set(a.user.id, entry);
  }
  const team = await Promise.all(
    [...roster.values()].map(async (r) => ({
      name: r.name,
      domains: [...r.domains].sort(),
      photoUrl: await resolvePhotoUrl(r.photoUrl),
    })),
  );

  const toPerson = async (u: {
    firstName: string | null;
    lastName: string | null;
    daliEmail: string | null;
    photoUrl: string | null;
  }): Promise<PartnerPerson> => ({
    name: fullName(u),
    email: u.daliEmail,
    photoUrl: await resolvePhotoUrl(u.photoUrl),
  });
  const managerUsers = new Map<string, (typeof assignments)[number]["user"]>();
  for (const a of assignments) {
    if (a.domain.code === "PM") managerUsers.set(a.user.id, a.user);
  }
  const managers = await Promise.all([...managerUsers.values()].map(toPerson));
  const currentPi = current ? project.projectTerms.find((pt) => pt.termId === current.id)?.pi : null;
  const daliContact = managers.length === 0 && currentPi ? await toPerson(currentPi) : null;

  const now = new Date();
  const sortedTerms = [...project.projectTerms].sort((a, b) => a.term.sortKey - b.term.sortKey);
  const endedAt = partnership?.endedAt && partnership.endedAt <= now ? partnership.endedAt : null;
  let contextLine: string | null;
  if (endedAt) {
    contextLine = projectContextLine({ kind: "ended", termCodes: sortedTerms.map((pt) => pt.term.code), endedAt });
  } else {
    const cardTerms = sortedTerms.map((pt) => ({
      id: pt.termId,
      code: pt.term.code,
      startMs: pt.term.startDate.getTime(),
      endMs: pt.term.endDate.getTime(),
    }));
    const term = currentCardTerm(cardTerms, now);
    const upcoming = term ?? cardTerms.find((t) => t.endMs >= now.getTime()) ?? cardTerms[cardTerms.length - 1];
    const termId = cardTerms.find((t) => t.code === term?.code)?.id;
    const milestones = termId ? await listShowOnProjectsMilestones(termId) : [];
    contextLine = projectContextLine({
      kind: "live",
      now,
      term,
      fallbackTermCode: upcoming?.code ?? null,
      milestones: milestones.map((m) => ({
        title: m.title,
        startsOn: m.startsOn.getTime(),
        endsOn: m.endsOn.getTime(),
      })),
    });
  }

  let wrapUp: PartnerWrapUp | null = null;
  if (endedAt && partnership && options.viewerUserId) {
    const surveyPending = partnership.surveySentAt !== null && partnership.surveySubmissionId === null;
    const [returnTerm, returnOpen, survey] = await Promise.all([
      defaultReturnTerm(),
      hasOpenReturn(project.id),
      surveyPending ? loadSurveyForm(options.viewerUserId) : Promise.resolve(null),
    ]);
    wrapUp = {
      projectPartnerId: partnership.id,
      returnTerm,
      returnOpen,
      survey: survey
        ? { questions: survey.questions, description: survey.description, versionUpdatedAt: survey.versionUpdatedAt }
        : null,
    };
  }

  const toDriveFile = async (
    f: (typeof sharedFileRows)[number],
  ): Promise<PartnerDriveFile> => ({
    id: f.id,
    title: f.title,
    fileName: f.currentVersion?.fileName ?? null,
    sizeBytes: f.currentVersion?.sizeBytes ?? null,
    contentType: f.currentVersion?.contentType ?? null,
    downloadUrl: f.currentVersion?.s3Key
      ? await getDownloadUrl(f.currentVersion.s3Key)
      : null,
    saveUrl: f.currentVersion?.s3Key
      ? await getDownloadUrl(f.currentVersion.s3Key, {
          fileName: downloadFileName(f.title, f.currentVersion.fileName),
        })
      : null,
  });

  const folderRows = pageRows.filter((p) => p.kind === "Folder");
  const folderIds = new Set(folderRows.map((f) => f.id));
  const sharedDocRows = pageRows.filter(
    (p) => p.kind !== "Folder" && p.partnerVisible,
  );
  const driveFiles = await Promise.all(sharedFileRows.map(toDriveFile));
  const filesById = new Map(driveFiles.map((f, i) => [sharedFileRows[i].id, f]));

  const toDriveDoc = (p: (typeof sharedDocRows)[number]): PartnerDriveDoc => ({
    id: p.id,
    title: p.title,
    iconEmoji: p.iconEmoji,
    updatedAt: p.updatedAt.toISOString(),
  });

  // A doc or file whose folder isn't in the tree (archived out from under it)
  // falls back to the root rather than disappearing.
  const inFolder = (id: string | null) => (id && folderIds.has(id) ? id : null);

  const folders = folderRows
    .map((f) => ({
      id: f.id,
      title: f.title,
      docs: sharedDocRows
        .filter((p) => inFolder(p.parentPageId) === f.id)
        .map(toDriveDoc),
      files: sharedFileRows
        .filter((r) => inFolder(r.folderPageId) === f.id)
        .map((r) => filesById.get(r.id)!),
    }))
    .filter((f) => f.docs.length > 0 || f.files.length > 0);

  const drive: PartnerDrive = {
    folders,
    docs: sharedDocRows
      .filter((p) => inFolder(p.parentPageId) === null)
      .map(toDriveDoc),
    files: sharedFileRows
      .filter((r) => inFolder(r.folderPageId) === null)
      .map((r) => filesById.get(r.id)!),
  };

  return {
    project: {
      id: project.id,
      name: project.name,
      iconEmoji: project.iconEmoji,
      description: project.description,
      imageUrl: await resolveProjectCover(project.imageUrl),
      terms: [...project.projectTerms]
        .sort((a, b) => a.term.sortKey - b.term.sortKey)
        .map((t) => t.term.code),
    },
    contextLine,
    wrappedUp: endedAt !== null,
    deploymentUrl: project.deploymentUrlPartnerVisible ? project.deploymentUrl : null,
    managers,
    daliContact,
    wrapUp,
    partnerSince: partnership?.startedAt?.toISOString() ?? null,
    currentTermCode: current?.code ?? null,
    team,
    timelineEpics,
    timelineTerms,
    editableEpics,
    drive,
    meetings,
    pendingMeetingRequests: meetingRequests.pending,
    declinedMeetingRequests: meetingRequests.declined,
    progress: options.productTracking ? await loadPartnerProgress(project.id, timelineEpics) : null,
  };
}
