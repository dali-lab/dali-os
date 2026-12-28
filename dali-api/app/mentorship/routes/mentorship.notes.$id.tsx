import { LISTS, personLabel } from "~/lib/page-trails";
import { data as withStatus, redirect, useLoaderData } from "react-router";
import type { Route } from "./+types/mentorship.notes.$id";
import { requireAuth, isLabMemberSession } from "~/lib/auth";
import { redirectToLogin } from "~/lib/login-next";
import { prisma } from "~/lib/db.server";
import { resolvePhotoUrl } from "~/lib/photo";
import { recordRouteVisit } from "~/lib/user-pages.server";
import { getPageAccess } from "~/lib/pageAccess.server";
import { getCollabToken } from "~/lib/collab-token.server";
import { canViewMentorship, canViewMentorNote } from "../lib/visibility";
import { canWarnMember, warningsFlagOn } from "../lib/warnings.server";
import { ensureMentorNotePage } from "../lib/pair-notebook.server";
import { readMentorNoteBlocks } from "../lib/note-body.server";
import { weekNumberInTerm } from "../lib/week";
import { MentorNoteView, type MentorNoteData } from "../components/MentorNoteView";
import type { MentorNoteOverlayError } from "../components/MentorNoteOverlay";

function fullName(u: { firstName: string; lastName: string }) {
  return `${u.firstName} ${u.lastName}`.trim();
}

export const meta: Route.MetaFunction = () => [
  { title: "Mentor note · DALI OS" },
];

export const handle = {
  breadcrumbTrail: (data: unknown) => [
    LISTS.mentorship,
    LISTS.mentorshipNotes,
    { label: personLabel((data as { mentee?: { firstName: string; lastName: string } }).mentee, "Mentor note") },
  ],
};

/** `?overlay` is the profile's note pop-up: a note the viewer can't open comes
 *  back as data, so the pop-up says so instead of the page's error screen. */
export async function loader(args: Route.LoaderArgs) {
  try {
    return await loadNote(args);
  } catch (e) {
    const overlay = new URL(args.request.url).searchParams.has("overlay");
    if (overlay && e instanceof Response && (e.status === 403 || e.status === 404)) {
      return withStatus(
        { id: args.params.id!, error: e.status === 403 ? ("forbidden" as const) : ("missing" as const) },
        { status: e.status },
      );
    }
    throw e;
  }
}

async function loadNote({ request, params }: Route.LoaderArgs) {
  const auth = await requireAuth(request);
  if (!auth.ok) return redirectToLogin(request);
  if (!(await isLabMemberSession(auth, request))) return redirect("/portal");
  if (!(await canViewMentorship(auth.user.sub))) {
    throw new Response("Forbidden", { status: 403 });
  }

  const note = await prisma.mentorNote.findUnique({
    where: { id: params.id! },
    select: {
      id: true,
      mentorId: true,
      menteeId: true,
      projectId: true,
      termId: true,
      domainId: true,
      weekOf: true,
      pageId: true,
      vibe: true,
      mentor: { select: { id: true, firstName: true, lastName: true } },
      mentee: { select: { id: true, firstName: true, lastName: true, photoUrl: true } },
    },
  });
  if (!note) throw new Response("Not found", { status: 404 });
  if (!(await canViewMentorNote(auth.user.sub, note))) {
    throw new Response("Forbidden", { status: 403 });
  }

  const { pageId } = await ensureMentorNotePage(note, auth.user.sub);
  const access = await getPageAccess(auth.user.sub, pageId);
  if (!access.canView) throw new Response("Forbidden", { status: 403 });

  // After the visibility gate — the note the viewer can open lands in recents.
  recordRouteVisit(
    auth.user.sub,
    `/mentorship/notes/${note.id}`,
    `${fullName(note.mentee)}, mentor note`,
    request,
  );

  const [project, term, domain, me] = await Promise.all([
    prisma.project.findUnique({
      where: { id: note.projectId },
      select: { name: true },
    }),
    prisma.term.findUnique({
      where: { id: note.termId },
      select: { code: true, startDate: true },
    }),
    prisma.domain.findUnique({
      where: { id: note.domainId },
      select: { displayName: true },
    }),
    prisma.user.findUnique({
      where: { id: auth.user.sub },
      select: { firstName: true, lastName: true },
    }),
  ]);

  const data: MentorNoteData = {
    id: note.id,
    pageId,
    weekOfIso: note.weekOf.toISOString(),
    weekNumber: term ? weekNumberInTerm(note.weekOf, term.startDate) : null,
    contentJson: await readMentorNoteBlocks({ pageId }),
    vibe: note.vibe,
    mentor: note.mentor,
    mentee: { ...note.mentee, photoUrl: await resolvePhotoUrl(note.mentee.photoUrl) },
    projectName: project?.name ?? "Unknown",
    termCode: term?.code ?? "?",
    domainDisplay: domain?.displayName ?? "Unknown",
    canEdit: access.canEdit,
    canWarn: (await warningsFlagOn(auth.user.sub, request)) && (await canWarnMember(auth.user.sub, note.menteeId)),
    collabToken: await getCollabToken(request),
    userName: [me?.firstName, me?.lastName].filter(Boolean).join(" ") || "Mentor",
  };
  return data;
}

export default function MentorNoteEditor() {
  const data = useLoaderData() as MentorNoteData | MentorNoteOverlayError;
  return (
    <main className="flex w-full min-w-0 flex-col gap-4">
      {"error" in data ? (
        <p className="text-sm text-muted-foreground" role="alert">
          {data.error === "forbidden" ? "You can't open this note." : "This note no longer exists."}
        </p>
      ) : (
        <MentorNoteView key={data.id} data={data} />
      )}
    </main>
  );
}
