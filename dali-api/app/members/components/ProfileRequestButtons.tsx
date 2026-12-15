import { Coffee, FileText } from "lucide-react";
import { useFetcher } from "react-router";
import { useDialog } from "~/components/ui/dialog";
import { cooldownCopy, type CoffeeChatKind, type RequestState, type RequestsBetween } from "~/members/lib/coffee-chat";
import { RequestHistory } from "./RequestHistory";

const REQUEST_BUTTONS = {
  CoffeeChat: {
    intent: "coffee-chat",
    icon: Coffee,
    label: "Coffee chat",
    sentLabel: "Coffee chat invite sent",
    title: (name: string) => `Invite ${name} to a coffee chat?`,
    description: (name: string) =>
      `${name} gets an email and a notification with your name, class and role, asking to grab coffee.`,
    confirmLabel: "Send invite",
  },
  ResumeReview: {
    intent: "resume-review",
    icon: FileText,
    label: "Resume review",
    sentLabel: "Resume review requested",
    title: (name: string) => `Ask ${name} to review your resume?`,
    description: (name: string) =>
      `${name} gets an email and a notification with your name, class and role, asking for a resume review.`,
    confirmLabel: "Send request",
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
    <div className="mt-1 flex shrink-0 flex-col items-end gap-1">
      <button
        type="button"
        onClick={() => void send()}
        disabled={disabled}
        className="inline-flex items-center gap-1.5 rounded-full border border-os-container px-3 py-1 text-[12px] font-semibold text-os-grey transition-colors hover:border-os-container-hi hover:text-foreground disabled:pointer-events-none disabled:opacity-70"
      >
        <Icon className="h-3.5 w-3.5" />
        {done ? copy.sentLabel : copy.label}
      </button>
      {state.state === "cooldown" && <p className="max-w-[16rem] text-right text-xs text-os-grey">{cooldownCopy(kind, state.opensAt)}</p>}
      {fetcher.data?.error && <p className="text-xs text-destructive">{fetcher.data.error}</p>}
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
  const hasHistory = requests.history.length > 0;
  if (isSelf || !(openTo.coffeeChats || openTo.resumeReviews || hasHistory)) return null;
  return (
    <div className="flex flex-col gap-3 sm:shrink-0 sm:items-end">
      <div className="flex flex-wrap gap-1.5 sm:justify-end">
        {openTo.coffeeChats && <RequestButton kind="CoffeeChat" firstName={firstName} state={requests.coffeeChat} />}
        {openTo.resumeReviews && <RequestButton kind="ResumeReview" firstName={firstName} state={requests.resumeReview} />}
      </div>
      {hasHistory && <RequestHistory entries={requests.history} firstName={firstName} />}
    </div>
  );
}
