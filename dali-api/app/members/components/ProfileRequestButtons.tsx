import { buttonClasses } from "~/components/ui/Button";
import { Coffee, FileText } from "lucide-react";
import { useFetcher } from "react-router";
import { useDialog } from "~/components/ui/dialog";
import { cooldownCopy, type CoffeeChatKind, type RequestState, type RequestsBetween } from "~/members/lib/coffee-chat";

const REQUEST_BUTTONS = {
  CoffeeChat: {
    intent: "coffee-chat",
    icon: Coffee,
    label: "Coffee chat",
    sentLabel: "Coffee chat invite sent",
    title: (name: string) => `Invite ${name} to a coffee chat?`,
    description: (name: string) =>
      `${name} gets an email and a notification with your name, class and role, asking to grab coffee.`,
    confirmLabel: "Send",
  },
  ResumeReview: {
    intent: "resume-review",
    icon: FileText,
    label: "Resume review",
    sentLabel: "Resume review requested",
    title: (name: string) => `Ask ${name} to review your resume?`,
    description: (name: string) =>
      `${name} gets an email and a notification with your name, class and role, asking for a resume review.`,
    confirmLabel: "Send",
  },
} as const;

function RequestButton({
  kind,
  firstName,
  state,
}: {
  kind: CoffeeChatKind;
  firstName: string;
  state: RequestState;
}) {
  const fetcher = useFetcher<{ error?: string } | null>();
  const { confirm } = useDialog();
  const busy = fetcher.state !== "idle";
  const done = state.state === "waiting" || busy;
  const disabled = done || state.state === "cooldown";
  const copy = REQUEST_BUTTONS[kind];
  const Icon = copy.icon;

  async function send() {
    const ok = await confirm({
      title: copy.title(firstName),
      description: copy.description(firstName),
      confirmLabel: copy.confirmLabel,
    });
    if (ok) fetcher.submit({ intent: copy.intent }, { method: "post" });
  }

  return (
    <div className="flex flex-col items-start gap-1">
      <button
        type="button"
        onClick={() => void send()}
        disabled={disabled}
        className={buttonClasses("secondary", "sm")}
      >
        <Icon className="size-icon-sm" />
        {done ? copy.sentLabel : copy.label}
      </button>
      {state.state === "cooldown" && <p className="text-xs text-os-id-sub">{cooldownCopy(kind, state.opensAt)}</p>}
      {fetcher.data?.error && <p role="alert" className="text-xs">{fetcher.data.error}</p>}
    </div>
  );
}

export function ProfileRequestButtons({
  isSelf,
  openTo,
  firstName,
  requests,
}: {
  isSelf: boolean;
  openTo: { coffeeChats: boolean; resumeReviews: boolean };
  firstName: string;
  requests: RequestsBetween;
}) {
  if (isSelf || !(openTo.coffeeChats || openTo.resumeReviews)) return null;
  return (
    <>
      {openTo.coffeeChats && <RequestButton kind="CoffeeChat" firstName={firstName} state={requests.coffeeChat} />}
      {openTo.resumeReviews && <RequestButton kind="ResumeReview" firstName={firstName} state={requests.resumeReview} />}
    </>
  );
}
