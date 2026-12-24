import type { StatusMeaning } from "~/lib/status-meaning";
import { Link } from "react-router";
import { buttonClasses } from "~/components/ui/Button";
import { Pill } from "~/components/ui/Pill";

type Notice = { label: string; dot: StatusMeaning; title: string; body: string };

export function applicationNotice(
  status: string,
  { waitlistRank, canApply }: { waitlistRank?: number | null; canApply?: boolean } = {},
): Notice | null {
  switch (status) {
    case "Submitted":
      return {
        label: "Under review",
        dot: "active",
        title: "Your application is under review",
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
        body: "If a seat opens before sign-ups close, you move in and get a notification.",
      };
    case "Rejected":
      return {
        label: "Not accepted",
        dot: "stopped",
        title: "Your sign-up wasn't accepted",
        body: "Browse other offerings to find another fit.",
      };
    case "Withdrawn":
      return {
        label: "Withdrawn",
        dot: "unset",
        title: "You withdrew",
        body: canApply
          ? "You can sign up again while sign-ups are open."
          : "Sign-ups for this offering are closed.",
      };
    default:
      return null;
  }
}

export function ApplicationStatusNotice({
  status,
  waitlistRank,
  canApply,
  courseHref,
}: {
  status: string | null;
  waitlistRank?: number | null;
  canApply?: boolean;
  courseHref?: string;
}) {
  const notice = status ? applicationNotice(status, { waitlistRank, canApply }) : null;
  if (!notice) return null;
  return (
    <div role="status" className="flex flex-col gap-2 rounded-os-item bg-popover p-3">
      <Pill dot={notice.dot} className="w-fit">
        {notice.label}
      </Pill>
      <p className="text-sm font-semibold text-foreground">{notice.title}</p>
      <p className="text-sm text-muted-foreground">{notice.body}</p>
      {status === "Approved" && courseHref && (
        <Link to={courseHref} className={buttonClasses("primary", "md", "w-full")}>
          Open course
        </Link>
      )}
    </div>
  );
}
