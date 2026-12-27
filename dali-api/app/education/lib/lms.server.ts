// Course-hub reads: the enrolled-student (and manager-preview) view of an
// offering. Materials are EducationOffering-workspace Pages; students get
// server-rendered read-only content (no Hocuspocus exposure), managers get
// /documents/:pageId links to the live editor.

import { moveFile, trashFile, updateFile } from "~/drive/lib/file-lifecycle.server";
import { emitPageMoved } from "~/drive/lib/page-moved.server";
import { updatePage } from "~/drive/lib/page-update.server";
import { memberActor, withEvents } from "~/lib/events/emit.server";
import { trashPage } from "~/drive/lib/page-trash.server";
import { prisma } from "~/lib/db.server";
import { createPage } from "~/drive/lib/page-create.server";
import { resolvePhotoUrl } from "~/lib/photo";
import { collabDocToHtml } from "~/collab/export";
import { readDocAsBlocks } from "~/collab/read";
import { listDiscussion } from "./announcements.server";
import { listAssignments } from "./assignments.server";
import { listThreads, offeringInstructorIds } from "./discussions.server";
import { studentVisibleFeedback } from "./student-notes.server";
import { isSessionCheckInOpen } from "./session-checkin.server";
import { isSessionUpcoming, summarizeAttended } from "./session-time";
import { needsRegrade } from "./regrade";
import type { AttendanceStatus } from "~/generated/prisma/client";
import { getJourneyProgress } from "~/journeys/lib/journey";
import type { JourneyContent } from "~/journeys/lib/types";

export async function listMaterialPages(offeringId: string) {
  const pages = await prisma.page.findMany({
    where: {
      workspaceType: "EducationOffering",
      workspaceId: offeringId,
      archivedAt: null,
      // Collaborative "workspace" docs live in their own hub tab, not Materials.
      studentEditable: false,
      kind: { in: ["FreeForm", "Folder"] },
    },
    orderBy: [{ position: "asc" }],
    select: { id: true, title: true, kind: true, parentPageId: true, updatedAt: true, sessionId: true },
  });
  // 2-level tree, top-level pages first with their children inline after.
  const topLevel = pages.filter((p) => p.parentPageId === null);
  const childrenByParent = new Map<string, typeof pages>();
  for (const p of pages) {
    if (!p.parentPageId) continue;
    const list = childrenByParent.get(p.parentPageId) ?? [];
    list.push(p);
    childrenByParent.set(p.parentPageId, list);
  }
  return topLevel.map((p) => ({
    id: p.id,
    title: p.title,
    isFolder: p.kind === "Folder",
    sessionId: p.sessionId,
    updatedAt: p.updatedAt,
    children: (childrenByParent.get(p.id) ?? []).map((c) => ({
      id: c.id,
      title: c.title,
      sessionId: c.sessionId,
      updatedAt: c.updatedAt,
    })),
  }));
}

/**
 * Collaborative "workspace" docs for an offering — pages marked studentEditable
 * that enrolled students co-edit live (a shared scratchpad / group doc), shown
 * alongside the session they belong to. Flat list (no nesting) in v1.
 */
export async function listWorkspaceDocs(offeringId: string) {
  return prisma.page.findMany({
    where: {
      workspaceType: "EducationOffering",
      workspaceId: offeringId,
      archivedAt: null,
      studentEditable: true,
    },
    orderBy: [{ position: "asc" }],
    // sessionId places the doc on the student timeline;
    // null = a whole-course shared doc.
    select: { id: true, title: true, sessionId: true },
  });
}

/**
 * Uploaded files (ProjectFile, S3-backed) attached to an offering, for the
 * student timeline. sessionId places a file under a session; null = a
 * whole-course file. `href` opens the standard Drive file viewer.
 */
export async function listOfferingFiles(offeringId: string) {
  const files = await prisma.projectFile.findMany({
    where: {
      workspaceType: "EducationOffering",
      workspaceId: offeringId,
      archivedAt: null,
    },
    orderBy: { updatedAt: "desc" },
    select: { id: true, title: true, sessionId: true },
  });
  return files.map((f) => ({
    id: f.id,
    title: f.title,
    sessionId: f.sessionId,
    href: `/documents/file/${f.id}`,
  }));
}

/**
 * A material page rendered server-side for read-only viewing. Returns null
 * when the page doesn't exist, is archived, or belongs to another workspace
 * (the offering scope IS the permission check — callers gate enrollment).
 */
export async function readMaterialPage(
  offeringId: string,
  pageId: string,
  opts: { skipShared?: boolean } = {},
) {
  const page = await prisma.page.findUnique({
    where: { id: pageId },
    select: {
      id: true,
      title: true,
      workspaceType: true,
      workspaceId: true,
      archivedAt: true,
      studentEditable: true,
    },
  });
  if (
    !page ||
    page.archivedAt !== null ||
    page.workspaceType !== "EducationOffering" ||
    page.workspaceId !== offeringId
  ) {
    return null;
  }
  const content =
    opts.skipShared && page.studentEditable ? null : await readDocAsBlocks(`doc:${page.id}:body`);
  return {
    id: page.id,
    title: page.title,
    studentEditable: page.studentEditable,
    content,
  };
}

/** Create a material page in the offering workspace (manager-gated at route). */
export async function createMaterialPage(args: {
  offeringId: string;
  title: string;
  parentPageId?: string | null;
  // A shared collaborative "workspace" doc enrolled students can co-edit
  // (co-edited by the class) vs a read-only material page (default).
  studentEditable?: boolean;
  /** A Folder groups materials and is never opened as a document itself. */
  kind?: "FreeForm" | "Folder";
  /** Optional link to a specific session — null/undefined = offering-wide. */
  sessionId?: string | null;
  actorId: string;
}): Promise<{ id: string } | { error: string; status: number }> {
  const title = args.title.trim();
  if (!title) return { error: "Title is required", status: 400 };

  // Nothing nests inside a folder except materials, and a folder is always
  // top-level — otherwise "folder" stops meaning anything.
  if (args.kind === "Folder" && args.parentPageId) {
    return { error: "Folders can't be nested", status: 400 };
  }

  if (args.parentPageId) {
    const parent = await prisma.page.findUnique({
      where: { id: args.parentPageId },
      select: { workspaceType: true, workspaceId: true, parentPageId: true },
    });
    if (
      !parent ||
      parent.workspaceType !== "EducationOffering" ||
      parent.workspaceId !== args.offeringId
    ) {
      return { error: "Parent page not found", status: 404 };
    }
    // 2-level tree: children can't have children.
    if (parent.parentPageId !== null) {
      return { error: "Pages only nest one level deep", status: 400 };
    }
  }

  const last = await prisma.page.findFirst({
    where: {
      workspaceType: "EducationOffering",
      workspaceId: args.offeringId,
      parentPageId: args.parentPageId ?? null,
    },
    orderBy: { position: "desc" },
    select: { position: true },
  });
  // Validate sessionId belongs to this offering when provided.
  if (args.sessionId) {
    const session = await prisma.educationSession.findUnique({
      where: { id: args.sessionId },
      select: { offeringId: true },
    });
    if (!session || session.offeringId !== args.offeringId) {
      return { error: "Session not found", status: 404 };
    }
  }

  const page = await createPage({
    data: {
      workspaceType: "EducationOffering",
      workspaceId: args.offeringId,
      title,
      kind: args.kind ?? "FreeForm",
      parentPageId: args.parentPageId ?? null,
      position: (last?.position ?? -1) + 1,
      studentEditable: args.studentEditable ?? false,
      createdById: args.actorId,
      sessionId: args.sessionId ?? null,
    },
    actor: memberActor(args.actorId),
  });
  return page;
}

/**
 * Move a material into a folder, or back to the top level. Only materials
 * move: a folder is always top-level, and nothing nests inside a material.
 */
export async function moveMaterialPage(args: {
  offeringId: string;
  pageId: string;
  parentPageId: string | null;
  actorId: string;
}): Promise<{ ok: true } | { error: string; status: number }> {
  const page = await prisma.page.findUnique({
    where: { id: args.pageId },
    select: { workspaceType: true, workspaceId: true, kind: true, parentPageId: true },
  });
  if (
    !page ||
    page.workspaceType !== "EducationOffering" ||
    page.workspaceId !== args.offeringId
  ) {
    return { error: "Page not found", status: 404 };
  }
  if (page.kind === "Folder") return { error: "Folders stay at the top level", status: 400 };

  if (args.parentPageId) {
    const parent = await prisma.page.findUnique({
      where: { id: args.parentPageId },
      select: { workspaceType: true, workspaceId: true, kind: true },
    });
    if (
      !parent ||
      parent.workspaceType !== "EducationOffering" ||
      parent.workspaceId !== args.offeringId
    ) {
      return { error: "Folder not found", status: 404 };
    }
    if (parent.kind !== "Folder") return { error: "Materials only nest in folders", status: 400 };
  }

  await withEvents(async (db) => {
    await db.page.update({ where: { id: args.pageId }, data: { parentPageId: args.parentPageId } });
    const placement = { workspaceType: page.workspaceType, workspaceId: page.workspaceId };
    await emitPageMoved(db, {
      pageId: args.pageId,
      actorId: args.actorId,
      from: { ...placement, parentPageId: page.parentPageId },
      to: { ...placement, parentPageId: args.parentPageId },
    });
  });
  return { ok: true };
}

/**
 * File an uploaded material (a ProjectFile, not a Page) into a materials folder,
 * or back to the offering root (folderId null). Same-offering guardrails as
 * moveMaterialPage: the file and the destination folder must both belong to
 * this offering's workspace, and the destination must be a folder.
 */
export async function moveMaterialFile(args: {
  offeringId: string;
  fileId: string;
  folderId: string | null;
  actorId: string;
}): Promise<{ ok: true } | { error: string; status: number }> {
  const file = await prisma.projectFile.findUnique({
    where: { id: args.fileId },
    select: { workspaceType: true, workspaceId: true },
  });
  if (
    !file ||
    file.workspaceType !== "EducationOffering" ||
    file.workspaceId !== args.offeringId
  ) {
    return { error: "File not found", status: 404 };
  }

  if (args.folderId) {
    const folder = await prisma.page.findUnique({
      where: { id: args.folderId },
      select: { workspaceType: true, workspaceId: true, kind: true },
    });
    if (
      !folder ||
      folder.workspaceType !== "EducationOffering" ||
      folder.workspaceId !== args.offeringId
    ) {
      return { error: "Folder not found", status: 404 };
    }
    if (folder.kind !== "Folder") return { error: "Files only nest in folders", status: 400 };
  }

  await moveFile({ fileId: args.fileId, folderPageId: args.folderId, actorId: args.actorId });
  return { ok: true };
}

/**
 * Rename a material page or folder. Same-offering guardrail as the move helpers:
 * the page must belong to this offering's workspace.
 */
export async function renameMaterialPage(args: {
  offeringId: string;
  pageId: string;
  title: string;
  actorId: string;
}): Promise<{ ok: true } | { error: string; status: number }> {
  const title = args.title.trim();
  if (!title) return { error: "Title is required", status: 400 };

  const page = await prisma.page.findUnique({
    where: { id: args.pageId },
    select: { workspaceType: true, workspaceId: true },
  });
  if (
    !page ||
    page.workspaceType !== "EducationOffering" ||
    page.workspaceId !== args.offeringId
  ) {
    return { error: "Page not found", status: 404 };
  }

  await updatePage({ pageId: args.pageId, data: { title, lastEditedById: args.actorId }, actorId: args.actorId });
  return { ok: true };
}

/** Rename an uploaded material file (a ProjectFile) in this offering. */
export async function renameMaterialFile(args: {
  offeringId: string;
  fileId: string;
  title: string;
  actorId: string;
}): Promise<{ ok: true } | { error: string; status: number }> {
  const title = args.title.trim();
  if (!title) return { error: "Title is required", status: 400 };

  const file = await prisma.projectFile.findUnique({
    where: { id: args.fileId },
    select: { workspaceType: true, workspaceId: true },
  });
  if (
    !file ||
    file.workspaceType !== "EducationOffering" ||
    file.workspaceId !== args.offeringId
  ) {
    return { error: "File not found", status: 404 };
  }

  await updateFile({ fileId: args.fileId, data: { title }, actorId: args.actorId });
  return { ok: true };
}

/**
 * Archive (soft-delete) a material page or folder — mirrors the standard Drive
 * DELETE, which sets archivedAt and drops the item from the list rather than
 * hard-deleting it. A folder can't be archived while it still holds material
 * pages or uploaded files, matching the Drive "empty the folder first" rule.
 */
export async function archiveMaterialPage(args: {
  offeringId: string;
  pageId: string;
  actorId: string;
}): Promise<{ ok: true } | { error: string; status: number }> {
  const page = await prisma.page.findUnique({
    where: { id: args.pageId },
    select: { workspaceType: true, workspaceId: true, kind: true },
  });
  if (
    !page ||
    page.workspaceType !== "EducationOffering" ||
    page.workspaceId !== args.offeringId
  ) {
    return { error: "Page not found", status: 404 };
  }

  if (page.kind === "Folder") {
    const [childPages, childFiles] = await Promise.all([
      prisma.page.count({
        where: { parentPageId: args.pageId, archivedAt: null },
      }),
      prisma.projectFile.count({
        where: { folderPageId: args.pageId, archivedAt: null },
      }),
    ]);
    if (childPages + childFiles > 0) {
      return {
        error: "Move or delete the items inside this folder first",
        status: 400,
      };
    }
  }

  await trashPage({ pageId: args.pageId, actorId: args.actorId, subtree: false });
  return { ok: true };
}

/** Archive (soft-delete) an uploaded material file in this offering. */
export async function archiveMaterialFile(args: {
  offeringId: string;
  fileId: string;
  actorId: string;
}): Promise<{ ok: true } | { error: string; status: number }> {
  const file = await prisma.projectFile.findUnique({
    where: { id: args.fileId },
    select: { workspaceType: true, workspaceId: true },
  });
  if (
    !file ||
    file.workspaceType !== "EducationOffering" ||
    file.workspaceId !== args.offeringId
  ) {
    return { error: "File not found", status: 404 };
  }

  await trashFile({ fileId: args.fileId, actorId: args.actorId });
  return { ok: true };
}

/**
 * Cross-course student dashboard for the /education landing: what needs the
 * student's attention now (open check-ins + unsubmitted assignments) and their
 * enrolled courses with progress. Powers the thin "what's next" shell that
 * wraps the per-course timeline (see specs/education-student-ui.md).
 */
export async function getStudentDashboard(userId: string) {
  const apps = await prisma.educationApplication.findMany({
    where: { applicantUserId: userId, status: "Approved" },
    select: {
      offeringId: true,
      offering: {
        select: {
          id: true,
          title: true,
          type: true,
          status: true,
          endsAt: true,
          closedOutAt: true,
          sessions: {
            orderBy: { sequence: "asc" },
            select: {
              id: true,
              sequence: true,
              title: true,
              datetime: true,
              endsAt: true,
              checkInOpenAt: true,
            },
          },
        },
      },
      attendances: { select: { sessionId: true, status: true } },
    },
  });

  const now = new Date();
  const openCheckIns: {
    sessionId: string;
    offeringTitle: string;
    sessionLabel: string;
    datetime: Date;
    endsAt: Date | null;
  }[] = [];
  const myCourses: {
    offeringId: string;
    title: string;
    type: string;
    attended: number;
    held: number;
    total: number;
    nextSessionAt: Date | null;
    isPast: boolean;
  }[] = [];
  const activeOfferingIds: string[] = [];

  for (const app of apps) {
    const off = app.offering;
    // Archived-and-closed-out is a course this student finished, so it belongs
    // in their past bucket (close-out archives). An archive with no close-out
    // is a course that was pulled, which shouldn't linger on the dashboard.
    if (off.status === "Archived" && off.closedOutAt == null) continue;
    const present = new Set(
      app.attendances.filter((a) => a.status === "Present").map((a) => a.sessionId),
    );
    const summary = summarizeAttended(off.sessions, app.attendances, off.type, now);
    const upcoming = off.sessions
      .filter((s) => isSessionUpcoming(s, now))
      .sort((a, b) => +new Date(a.datetime) - +new Date(b.datetime));
    const isPast = off.closedOutAt != null || (off.endsAt != null && off.endsAt < now);
    if (off.status === "Published" && !isPast) activeOfferingIds.push(off.id);
    myCourses.push({
      offeringId: off.id,
      title: off.title,
      type: off.type,
      attended: summary.attended,
      held: summary.held,
      total: summary.total,
      nextSessionAt: upcoming[0]?.datetime ?? null,
      isPast,
    });
    for (const s of off.sessions) {
      if (present.has(s.id)) continue;
      if (isSessionCheckInOpen(s)) {
        openCheckIns.push({
          sessionId: s.id,
          offeringTitle: off.title,
          sessionLabel: s.title ? `${s.sequence}. ${s.title}` : `Session ${s.sequence}`,
          datetime: s.datetime,
          endsAt: s.endsAt,
        });
      }
    }
  }

  const activeSessionIds = apps
    .filter((a) => activeOfferingIds.includes(a.offeringId))
    .flatMap((a) => a.offering.sessions.map((s) => s.id));
  const assignments =
    activeOfferingIds.length > 0
      ? await prisma.educationAssignment.findMany({
          where: {
            OR: [{ offeringId: { in: activeOfferingIds } }, { sessionId: { in: activeSessionIds } }],
            AND: [{ OR: [{ dueAt: null }, { dueAt: { gte: now } }] }],
          },
          select: {
            id: true,
            title: true,
            dueAt: true,
            offeringId: true,
            session: { select: { offeringId: true } },
          },
        })
      : [];
  const mySubs =
    assignments.length > 0
      ? await prisma.educationSubmission.findMany({
          where: { studentId: userId, assignmentId: { in: assignments.map((a) => a.id) } },
          select: { assignmentId: true, submittedAt: true },
        })
      : [];
  const submitted = new Set(
    mySubs.filter((s) => s.submittedAt != null).map((s) => s.assignmentId),
  );
  const titleByOffering = new Map(apps.map((a) => [a.offeringId, a.offering.title]));
  const dueSoon = assignments
    .filter((a) => !submitted.has(a.id))
    .map((a) => {
      const offeringId = a.offeringId ?? a.session?.offeringId ?? null;
      return {
        assignmentId: a.id,
        offeringId,
        offeringTitle: offeringId ? (titleByOffering.get(offeringId) ?? "") : "",
        title: a.title,
        dueAt: a.dueAt,
      };
    })
    .filter((a) => a.offeringId != null)
    .sort(
      (x, y) =>
        (x.dueAt ? +new Date(x.dueAt) : Infinity) - (y.dueAt ? +new Date(y.dueAt) : Infinity),
    );

  return { openCheckIns, dueSoon, myCourses };
}

/** Session list for the hub — includes the caller's own attendance marks. */
export async function listSessionsWithMyAttendance(
  offeringId: string,
  applicationId: string | null,
) {
  const sessions = await prisma.educationSession.findMany({
    where: { offeringId },
    orderBy: { sequence: "asc" },
    select: {
      id: true,
      sequence: true,
      title: true,
      datetime: true,
      endsAt: true,
      location: true,
      notes: true,
      recordingUrl: true,
      checkInOpenAt: true,
      journeyModuleIds: true,
    },
  });
  // checkInOpenAt is internal — students only need the derived "is it open now"
  // boolean, so the raw timestamp never leaves the server.
  const shape = (s: (typeof sessions)[number], status: AttendanceStatus | null) => {
    const { checkInOpenAt, ...rest } = s;
    return { ...rest, checkInOpen: isSessionCheckInOpen(s), myAttendance: status };
  };
  if (!applicationId) return sessions.map((s) => shape(s, null));
  const marks = await prisma.educationAttendance.findMany({
    where: { applicationId },
    select: { sessionId: true, status: true },
  });
  const bySession = new Map(marks.map((m) => [m.sessionId, m.status]));
  return sessions.map((s) => shape(s, bySession.get(s.id) ?? null));
}

/**
 * Everything the course page renders, assembled server-side so the member and
 * portal hub loaders stay thin. Callers gate access (requireEnrollment)
 * before calling.
 */
export async function getHubData(args: {
  offeringId: string;
  userId: string;
  applicationId: string | null;
  isManager: boolean;
}) {
  const offering = await prisma.educationOffering.findUnique({
    where: { id: args.offeringId },
    select: { id: true, title: true, type: true, descriptionDocId: true },
  });
  if (!offering) return null;

  const instructorIds = await offeringInstructorIds(args.offeringId);

  // Who's teaching, and who else is in the room. A student had no way to see
  // either from inside the hub.
  const [instructors, classmates] = await Promise.all([
    prisma.instructorAssignment.findMany({
      where: { offeringId: args.offeringId },
      select: {
        user: { select: { id: true, firstName: true, lastName: true, photoUrl: true } },
      },
    }),
    prisma.educationApplication.findMany({
      where: { offeringId: args.offeringId, status: "Approved" },
      orderBy: { submittedAt: "asc" },
      select: {
        applicant: { select: { id: true, firstName: true, lastName: true, photoUrl: true } },
      },
    }),
  ]);

  const [
    descriptionHtml,
    announcements,
    sessions,
    materials,
    workspaceDocs,
    files,
    assignments,
    threads,
    mySubmissions,
    myFeedback,
    me,
  ] = await Promise.all([
    offering.descriptionDocId
      ? collabDocToHtml(offering.descriptionDocId)
      : Promise.resolve(""),
    listDiscussion(args.offeringId),
    listSessionsWithMyAttendance(args.offeringId, args.applicationId),
    listMaterialPages(args.offeringId),
    listWorkspaceDocs(args.offeringId),
    listOfferingFiles(args.offeringId),
    listAssignments(args.offeringId),
    listThreads(args.offeringId, instructorIds),
    prisma.educationSubmission.findMany({
      where: { studentId: args.userId },
      select: { assignmentId: true, submittedAt: true, grade: true, score: true, gradedAt: true },
    }),
    // Student-visible lane only — the safe reader by construction.
    args.applicationId
      ? studentVisibleFeedback(args.applicationId)
      : Promise.resolve(null),
    prisma.user.findUnique({
      where: { id: args.userId },
      select: { firstName: true, lastName: true },
    }),
  ]);

  const myCertificate = args.applicationId
    ? await prisma.educationCertificate.findUnique({
        where: { applicationId: args.applicationId },
        select: { id: true },
      })
    : null;

  const submissionByAssignment = new Map(mySubmissions.map((s) => [s.assignmentId, s]));

  // The paired journey, with this viewer's progress. A learner pinned to a
  // snapshot sees that snapshot's shape, matching the journey pages.
  const paired = await prisma.educationOffering.findUnique({
    where: { id: args.offeringId },
    select: {
      journey: {
        select: {
          id: true,
          published: true,
          domain: { select: { code: true } },
          progress: { where: { userId: args.userId }, select: { completed: true, version: { select: { content: true } } } },
        },
      },
    },
  });
  let journey: {
    id: string;
    href: string;
    title: string;
    done: number;
    total: number;
    started: boolean;
    modules: { id: string; title: string; href: string; done: boolean }[];
  } | null = null;
  if (paired?.journey) {
    const j = paired.journey;
    const effective = (j.progress[0]?.version?.content ?? j.published) as unknown as JourneyContent | null;
    if (effective) {
      const completed = new Set(j.progress[0]?.completed ?? []);
      const { done, total } = getJourneyProgress(effective, completed);
      const href = `/journeys/${j.domain.code.toLowerCase()}/${j.id}`;
      journey = {
        id: j.id,
        href,
        modules: effective.modules.map((m) => ({
          id: m.id,
          title: m.title?.trim() || "Untitled module",
          href: `${href}/${m.id}`,
          done: completed.has(m.id),
        })),
        title: effective.title?.trim() || "Untitled journey",
        done,
        total,
        started: j.progress.length > 0,
      };
    }
  }

  return {
    journey,
    offering: {
      id: offering.id,
      title: offering.title,
      descriptionHtml,
    },
    instructors: await Promise.all(
      instructors.map(async (i) => ({
        id: i.user.id,
        name: `${i.user.firstName} ${i.user.lastName}`.trim(),
        photoUrl: await resolvePhotoUrl(i.user.photoUrl),
      })),
    ),
    classmates: await Promise.all(
      classmates.map(async (c) => ({
        id: c.applicant.id,
        name: `${c.applicant.firstName} ${c.applicant.lastName}`.trim(),
        photoUrl: await resolvePhotoUrl(c.applicant.photoUrl),
        isMe: c.applicant.id === args.userId,
      })),
    ),
    // Passed through whole: the discussion component renders authors, replies
    // and the announcement/message distinction itself.
    announcements,
    sessions,
    myAttendance: summarizeAttended(
      sessions,
      sessions.flatMap((s) => (s.myAttendance ? [{ sessionId: s.id, status: s.myAttendance }] : [])),
      offering.type,
    ),
    materials,
    workspaceDocs,
    files,
    assignments: assignments.map((a) => {
      const sub = submissionByAssignment.get(a.id);
      return {
        id: a.id,
        title: a.title,
        dueAt: a.dueAt,
        points: a.points,
        sessionSequence: a.sessionSequence,
        mySubmittedAt: sub?.submittedAt ?? null,
        graded: sub?.gradedAt != null,
        needsRegrade: needsRegrade(sub),
        myGrade: sub?.gradedAt ? sub.grade : null,
        myScore: sub?.gradedAt ? sub.score : null,
      };
    }),
    threads,
    myFeedback,
    myCertificateId: myCertificate?.id ?? null,
    isManager: args.isManager,
    currentUserId: args.userId,
    currentUserName: me ? `${me.firstName} ${me.lastName}`.trim() : "Student",
  };
}
