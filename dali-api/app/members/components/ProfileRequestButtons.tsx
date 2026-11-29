import { Coffee, FileText } from "lucide-react";
import { useFetcher } from "react-router";
import { useDialog } from "~/components/ui/dialog";
import { IdCardCta } from "./ProfileIdCard";

const REQUEST_BUTTONS = {
  CoffeeChat: {
    intent: "coffee-chat",
    icon: Coffee,
    label: "Coffee chat",
    sentLabel: "Coffee chat invite sent",
    title: (name: string) => `Invite ${name} to a coffee chat?`,
    description: (name: string) =>
      `${name} gets an email and a notification that someone wants to grab coffee. They see your name only if they accept.`,
    confirmLabel: "Send invite",
  },
  ResumeReview: {
    intent: "resume-review",
    icon: FileText,
    label: "Resume review",
    sentLabel: "Resume review requested",
    title: (name: string) => `Ask ${name} to review your resume?`,
    description: (name: string) =>
      `${name} gets an email and a notification that someone wants a resume review. They see your name only if they accept.`,
    confirmLabel: "Send request",
  },
} as const;

function useRequest(kind: keyof typeof REQUEST_BUTTONS, firstName: string, sent: boolean) {
  const fetcher = useFetcher<{ error?: string } | null>();
  const { confirm } = useDialog();
  const copy = REQUEST_BUTTONS[kind];
  const done = sent || fetcher.state !== "idle";
  async function send() {
    const ok = await confirm({
      title: copy.title(firstName),
      description: copy.description(firstName),
      confirmLabel: copy.confirmLabel,
    });
    if (ok) fetcher.submit({ intent: copy.intent }, { method: "post" });
  }
  return { copy, done, send, error: fetcher.data?.error };
}

function CardRequest({
  kind,
  firstName,
  sent,
  primary,
}: {
  kind: keyof typeof REQUEST_BUTTONS;
  firstName: string;
  sent: boolean;
  primary: boolean;
}) {
  const { copy, done, send, error } = useRequest(kind, firstName, sent);
  const Icon = copy.icon;
  return (
    <div className="flex flex-col gap-1">
      {primary ? (
        <IdCardCta
          icon={<Icon />}
          title={done ? copy.sentLabel : copy.label}
          subtitle={done ? `We let ${firstName} know` : `Find a time with ${firstName}`}
          onClick={() => void send()}
          disabled={done}
        />
      ) : (
        <button
          type="button"
          onClick={() => void send()}
          disabled={done}
          className="inline-flex items-center gap-1.5 self-start rounded-full bg-os-id-chip px-3.5 py-2 text-[13px] font-bold text-os-id-chip-ink transition-opacity hover:opacity-90 disabled:opacity-70"
        >
          <Icon className="size-3.5" aria-hidden />
          {done ? copy.sentLabel : copy.label}
        </button>
      )}
      {error && <p className="text-xs text-destructive">{error}</p>}
    </div>
  );
}

/** The ID card's version: the first open request is the big call to action. */
export function ProfileRequestCta({
  openTo,
  firstName,
  coffeeChatSent,
  resumeReviewSent,
}: {
  openTo: { coffeeChats: boolean; resumeReviews: boolean };
  firstName: string;
  coffeeChatSent: boolean;
  resumeReviewSent: boolean;
}) {
  if (!(openTo.coffeeChats || openTo.resumeReviews)) return null;
  return (
    <div className="flex flex-col gap-2">
      {openTo.resumeReviews && openTo.coffeeChats && (
        <CardRequest kind="ResumeReview" firstName={firstName} sent={resumeReviewSent} primary={false} />
      )}
      <CardRequest
        kind={openTo.coffeeChats ? "CoffeeChat" : "ResumeReview"}
        firstName={firstName}
        sent={openTo.coffeeChats ? coffeeChatSent : resumeReviewSent}
        primary
      />
    </div>
  );
}
