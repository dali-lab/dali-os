import { requireAuth } from "~/lib/auth";
import { prisma } from "~/lib/db.server";
import { zoneLabel } from "~/lib/timezone";
import { resolvePhotoUrl } from "~/lib/photo";
import { ownerName, ownerPath } from "~/booking/lib/links.server";
import { calendarCoverage, loadHostTimezone, loadWorkingHours } from "~/booking/lib/slots.server";
import { summarizeWindows } from "~/booking/lib/host-ui";
import type { LinkEditorProps } from "~/booking/components/LinkEditor";
import { redirectToLogin } from "~/lib/login-next";
import { bookingFlagOn } from "~/booking/lib/route-helpers.server";

export async function requireHostPage(request: Request): Promise<string> {
  const auth = await requireAuth(request);
  if (!auth.ok) throw redirectToLogin(request);
  const userId = auth.user.sub;
  if (!(await bookingFlagOn(userId, request))) throw new Response("Not found", { status: 404 });
  return userId;
}

export async function loadEditorContext(userId: string): Promise<Omit<LinkEditorProps, "link">> {
  const now = new Date();
  const [owner, timezone, hours, calendar, googleLinks] = await Promise.all([
    prisma.user.findUniqueOrThrow({
      where: { id: userId },
      select: { id: true, handle: true, firstName: true, lastName: true, photoUrl: true },
    }),
    loadHostTimezone(userId),
    loadWorkingHours({ ownerId: userId, useWorkingHours: true, windows: [] }),
    calendarCoverage(userId),
    prisma.userCalendarLink.findMany({
      where: { userId, provider: "Google", enabled: true },
      select: { externalEmail: true },
    }),
  ]);
  return {
    hostName: ownerName(owner),
    hostPhotoUrl: await resolvePhotoUrl(owner.photoUrl),
    handle: ownerPath(owner),
    hoursSummary: summarizeWindows(hours, zoneLabel(now, timezone)),
    workingDays: hours.filter((h) => h.enabled).map((h) => h.dayOfWeek),
    calendarNames: googleLinks.map((l) => l.externalEmail).filter((e): e is string => Boolean(e)),
    calendar,
    today: new Intl.DateTimeFormat("en-CA", { timeZone: timezone, year: "numeric", month: "2-digit", day: "2-digit" }).format(now),
    timezone,
  };
}
