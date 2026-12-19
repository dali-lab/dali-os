import { Link } from "react-router";
import { buttonClasses } from "~/components/ui/Button";
import { Pill, type PillTone } from "~/components/ui/Pill";

type Notice = { label: string; dot: PillTone; title: string; body: string };

export function applicationNotice(
  status: string,
  { waitlistRank, canApply }: { waitlistRank?: number | null; canApply?: boolean } = {},
): Notice | null {
  switch (status) {
    case "Submitted":
      return {
        label: "Under review",
        dot: "accent",
        title: "Your application is under review",
        body: "You'll get an update when an instructor decides.",
      };
    case "Approved":
      return {
        label: "Enrolled",
        dot: "success",
        title: "You're enrolled",
        body: "Sessions, assignments and materials are in the course.",
      };
    case "Waitlisted":
      return {
        label: "Waitlisted",
        dot: "warning",
        title: waitlistRank ? `You're number ${waitlistRank} on the waitlist` : "You're on the waitlist",
        body: "If a seat opens before sign-ups close, you move in and get a notification.",
      };
    case "Rejected":
      return {
        label: "Not accepted",
        dot: "danger",
        title: "Your sign-up wasn't accepted",
        body: "Browse other offerings to find another fit.",
      };
    case "Withdrawn":
      return {
        label: "Withdrawn",
        dot: "neutral",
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
    <div role="status" className="flex flex-col gap-2 rounded-os-item bg-background p-3">
      <Pill size="sm" dot={notice.dot} className="w-fit">
        {notice.label}
      </Pill>
      <p className="text-sm font-semibold text-foreground">{notice.title}</p>
      <p className="text-sm text-os-grey">{notice.body}</p>
      {status === "Approved" && courseHref && (
        <Link to={courseHref} className={buttonClasses("primary", "sm", "w-full justify-center")}>
          Open course
        </Link>
      )}
    </div>
  );
}
