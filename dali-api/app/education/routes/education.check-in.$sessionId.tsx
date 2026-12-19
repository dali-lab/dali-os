import { useLoaderData } from "react-router";
import { BackLink } from "~/journeys/components/BackLink";
import type { Route } from "./+types/education.check-in.$sessionId";
import { requireAuth } from "~/lib/auth";
import { redirectToLogin } from "~/lib/login-next";
import { prisma } from "~/lib/db.server";
import { isSessionCheckInOpen } from "~/education/lib/session-checkin.server";
import { formatSessionWhen } from "~/lib/display";
import { resolveUserTimeZone } from "~/lib/timezone";
import { SelfCheckInCard } from "~/components/SelfCheckInCard";
import { useOsShellRoot } from "~/lib/os-shell";

export const meta: Route.MetaFunction = ({ data }) => [
  { title: `Session check-in · ${data?.isMember ? "DALI OS" : "DALI"}` },
];

export function checkInBlockedReason(status: string | null): string | null {
  switch (status) {
    case "Approved":
      return null;
    case "Submitted":
      return "Your application is still under review, so you can't check in yet.";
    case "Waitlisted":
      return "You're on the waitlist for this course, so you can't check in.";
    default:
      return "You're not enrolled in this course, so you can't check in.";
  }
}

// Shell-free on purpose: the member layout redirects non-members to /portal, which swallowed QR scans.
export async function loader({ request, params }: Route.LoaderArgs) {
  const auth = await requireAuth(request);
  if (!auth.ok) return redirectToLogin(request);

  const session = await prisma.educationSession.findUnique({
    where: { id: params.sessionId! },
    select: {
      id: true,
      sequence: true,
      title: true,
      datetime: true,
      endsAt: true,
      location: true,
      checkInOpenAt: true,
      offering: { select: { id: true, title: true } },
    },
  });
  if (!session) throw new Response("Not found", { status: 404 });

  const [application, viewer] = await Promise.all([
    prisma.educationApplication.findFirst({
      where: {
        offeringId: session.offering.id,
        applicantUserId: auth.user.sub,
      },
      select: {
        id: true,
        status: true,
        attendances: { where: { sessionId: session.id }, select: { status: true } },
      },
    }),
    prisma.user.findUnique({
      where: { id: auth.user.sub },
      select: { timeZone: true },
    }),
  ]);

  const isMember = auth.user.type === "member";
  const enrolled = application?.status === "Approved";
  const base = isMember ? "/education" : "/portal/education";
  return {
    isMember,
    courseHref: enrolled ? `${base}/${session.offering.id}/hub` : `${base}/${session.offering.id}`,
    timeZone: resolveUserTimeZone(viewer),
    sessionId: session.id,
    courseTitle: session.offering.title,
    sessionLabel: session.title
      ? `${session.sequence}. ${session.title}`
      : `Session ${session.sequence}`,
    datetime: session.datetime,
    endsAt: session.endsAt,
    location: session.location,
    open: isSessionCheckInOpen(session),
    blocked: checkInBlockedReason(application?.status ?? null),
    alreadyPresent: enrolled && application?.attendances[0]?.status === "Present",
  };
}

export default function EducationSessionCheckIn() {
  useOsShellRoot(true);
  const data = useLoaderData<typeof loader>();
  return (
    <SelfCheckInCard
      eyebrow={data.courseTitle}
      title={data.sessionLabel}
      when={`${formatSessionWhen(data.datetime, data.endsAt, data.timeZone)}${data.location ? ` · ${data.location}` : ""}`}
      blocked={data.blocked}
      open={data.open}
      alreadyPresent={data.alreadyPresent}
      closedText="Check-in isn't open for this session right now. Ask your instructor to open it."
      postUrl={`/api/education/sessions/${data.sessionId}/check-in`}
      extra={() => (
        <div className="mt-5 flex justify-center">
          <BackLink to={data.courseHref}>{`Back to ${data.courseTitle}`}</BackLink>
        </div>
      )}
    />
  );
}
