import { resolvePhotoUrl } from "~/lib/photo";
import { redirect, useLoaderData } from "react-router";
import type { ShouldRevalidateFunctionArgs } from "react-router";
import { skipClientOnlySearchChange } from "~/lib/should-revalidate";
import type { Route } from "./+types/core.communications.announcements";
import { coreHandle } from "~/core/coreNav";
import { listPublishedForms } from "~/forms/lib/form-binding.server";
import { prisma } from "~/lib/db.server";
import { listVisibleGroupsForUser } from "~/lib/groups.server";
import { requireAuth } from "~/lib/auth";
import { cancelScheduledAnnouncement } from "~/lib/announcement-records.server";
import { redirectToLogin } from "~/lib/login-next";
import { isCore, isAdmin } from "~/lib/roles";
import { ACTIVE_LAB_MEMBER_WHERE, MEMBER_LIST_ORDER_BY } from "~/lib/prisma-shapes";
import { fullName } from "~/lib/display";
import { AnnouncementsPage } from "~/core/components/AnnouncementsPage";
import { announcementFilter, countAnnouncements, loadPendingAnnouncements, loadSentAnnouncements } from "~/core/lib/announcements-sent.server";


export const handle = coreHandle("announcements");

export const meta: Route.MetaFunction = () => [
  { title: "Announcements · Core · DALI OS" },
];

// Admin composer: write an announcement or a todo and send it to the whole
// lab, specific people, or a user group, with an optional due date and an
// optional attached published form. Sending fans out via the shared
// /api/notifications/send endpoint (one Notification row per recipient).

// The ?formId= and ?audience= seeds are client side.
export function shouldRevalidate(args: ShouldRevalidateFunctionArgs) {
  return skipClientOnlySearchChange(args, ["q", "view"]);
}

export async function loader({ request }: Route.LoaderArgs) {
  const auth = await requireAuth(request);
  if (!auth.ok) return redirectToLogin(request);
  if (!(await isCore(auth.user.sub))) return redirect("/");

  // Recipient picker + the "Whole lab" count are the current-members audience:
  // a DALIMember who is Active (not an alumnus). Term-independent so it matches
  // resolveAllLabMembers on the send side and reaches members with no
  // assignments this term yet (e.g. next-term hires). Alumni are excluded here —
  // reach them via the "Alumni" group instead.
  const [users, visibleGroups, forms] = await Promise.all([
    prisma.user.findMany({
      where: ACTIVE_LAB_MEMBER_WHERE,
      orderBy: MEMBER_LIST_ORDER_BY,
      select: { id: true, firstName: true, lastName: true, daliEmail: true, photoUrl: true },
    }),
    listVisibleGroupsForUser(auth.user.sub),
    listPublishedForms(),
  ]);

  const groupById = new Map(visibleGroups.map((g) => [g.id, g]));
  const filter = announcementFilter(new URL(request.url).searchParams);
  const [pending, sentPage, matching, total] = await Promise.all([
    loadPendingAnnouncements(users.map((u) => u.id), groupById, filter),
    loadSentAnnouncements(null, groupById, filter),
    countAnnouncements(filter),
    countAnnouncements(),
  ]);

  return {
    members: await Promise.all(
      users.map(async (u) => ({
        id: u.id,
        name: fullName(u),
        email: u.daliEmail,
        photoUrl: await resolvePhotoUrl(u.photoUrl),
      })),
    ),
    groups: visibleGroups.map((g) => ({
      id: g.id,
      name: g.name,
      systemKey: g.systemKey,
      memberCount: g.memberIds.length,
    })),
    publishedForms: forms,
    pending,
    sent: sentPage.items,
    sentNextCursor: sentPage.nextCursor,
    matching,
    total,
    viewerIsAdmin: await isAdmin(auth.user.sub),
  };
}

// Cancel a pending scheduled announcement. The updateMany's sentAt guard
// races cleanly with the job's CAS claim — whichever lands first wins.
export async function action({ request }: Route.ActionArgs) {
  const auth = await requireAuth(request);
  if (!auth.ok) return redirectToLogin(request);
  if (!(await isCore(auth.user.sub))) return redirect("/");

  const form = await request.formData();
  if (String(form.get("intent")) !== "cancel-scheduled") {
    return Response.json({ error: "Unknown intent" }, { status: 400 });
  }
  const id = String(form.get("id") ?? "");
  const canceled = await cancelScheduledAnnouncement(id, { userId: auth.user.sub, request });
  return { ok: true, canceled };
}


export default function AnnouncementsRoute() {
  return <AnnouncementsPage data={useLoaderData<typeof loader>()} />;
}
