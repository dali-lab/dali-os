import type { StatusMeaning } from "~/lib/status-meaning";
import { Pill } from "~/components/ui/Pill";

type Notice = { label: string; dot: StatusMeaning; title: string; body: string };

export function applicationNotice(
  status: string,
  { waitlistRank, canApply }: { waitlistRank?: number | null; canApply?: boolean } = {},
): Notice | null {
  switch (status) {
    case "Submitted":
      return {
        label: "In review",
        dot: "waiting",
        title: "Your application is in review",
        body: "You'll get an update when an instructor decides.",
      };
    case "Approved":
      return {
        label: "Enrolled",
        dot: "done",
        title: "You're enrolled",
        body: "Sessions, assignments and materials are in the course.",
      };
    case "Waitlisted":
      return {
        label: "Waitlisted",
        dot: "waiting",
        title: waitlistRank ? `You're number ${waitlistRank} on the waitlist` : "You're on the waitlist",
        body: "If a seat opens before sign-up closes, you move in and get a notification.",
      };
    case "Rejected":
      return {
        label: "Not accepted",
        dot: "stopped",
        title: "Your sign-up wasn't accepted",
        body: "Offerings has the other courses you can take.",
      };
    case "Withdrawn":
      return {
        label: "Withdrawn",
        dot: "unset",
        title: "You withdrew",
        body: canApply
          ? "You can sign up again while sign-up is open."
          : "Sign-up for this course is closed.",
      };
    default:
      return null;
  }
}

export function ApplicationStatusNotice({
  status,
  waitlistRank,
  canApply,
}: {
  status: string | null;
  waitlistRank?: number | null;
  canApply?: boolean;
}) {
  const notice = status ? applicationNotice(status, { waitlistRank, canApply }) : null;
  if (!notice) return null;
  return (
    <div role="status" className="flex flex-col gap-2 border-t border-border pt-4">
      <Pill dot={notice.dot} className="w-fit">
        {notice.label}
      </Pill>
      <p className="text-sm font-semibold text-foreground">{notice.title}</p>
      <p className="text-sm text-muted-foreground">{notice.body}</p>
    </div>
  );
}
