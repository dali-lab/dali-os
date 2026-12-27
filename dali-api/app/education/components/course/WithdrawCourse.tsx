import { useFetcher } from "react-router";
import { Button } from "~/components/ui/Button";
import { useDialog } from "~/components/ui/dialog";
import { cn } from "~/lib/cn";
import { DROP_AFTER_START_MESSAGE, enrolledDropLocked, firstSessionStart } from "~/education/lib/withdraw-rules";

/** Gives up a seat, a place on the waitlist or an application. Enrolled students can't once the course has started. */
export function WithdrawCourse({
  title,
  status,
  sessions,
  action,
  now = new Date(),
  className,
}: {
  title: string;
  status: "Submitted" | "Approved" | "Waitlisted";
  sessions: { datetime: string | Date }[];
  action?: string;
  now?: Date;
  className?: string;
}) {
  const fetcher = useFetcher<{ ok?: boolean; error?: string }>();
  const { confirm } = useDialog();
  const pending = fetcher.state !== "idle";
  const error = pending ? undefined : fetcher.data?.error;
  const approved = status === "Approved";

  if (approved && enrolledDropLocked(firstSessionStart(sessions), now)) {
    return <p className={cn("text-sm text-muted-foreground", className)}>{DROP_AFTER_START_MESSAGE}</p>;
  }
  return (
    <div className={cn("flex flex-col gap-1", className)}>
      <Button
        variant="ghost"
        className="w-full"
        pending={pending}
        onClick={async () => {
          const ok = await confirm({
            title: `Withdraw from ${title}?`,
            description: approved
              ? "You give up your seat in this course."
              : "This removes your sign-up. You can sign up again while sign-up is open.",
            confirmLabel: "Withdraw",
            tone: "destructive",
          });
          if (ok) fetcher.submit({ intent: "withdraw" }, { method: "post", action });
        }}
      >
        Withdraw
      </Button>
      {error && (
        <p role="alert" className="text-xs text-destructive">
          {error}
        </p>
      )}
    </div>
  );
}
