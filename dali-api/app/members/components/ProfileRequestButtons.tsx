import { Coffee, FileText } from "lucide-react";
import { useFetcher } from "react-router";
import { useDialog } from "~/components/ui/dialog";
import { cn } from "~/lib/cn";
import { ID_CARD_PRESSABLE } from "./ProfileIdCard";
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

function useRequest(kind: CoffeeChatKind, firstName: string, state: RequestState) {
  const fetcher = useFetcher<{ error?: string } | null>();
  const { confirm } = useDialog();
  const copy = REQUEST_BUTTONS[kind];
  const done = state.state === "waiting" || fetcher.state !== "idle";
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
  state,
  primary,
}: {
  kind: CoffeeChatKind;
  firstName: string;
  state: RequestState;
  /** The first ask is the solid button; any after it take the card's quiet style. */
  primary: boolean;
}) {
  const { copy, done, send, error } = useRequest(kind, firstName, state);
  const Icon = copy.icon;
  return (
    <div className="flex flex-col gap-1">
      <button
        type="button"
        onClick={() => void send()}
        disabled={done || state.state === "cooldown"}
        className={cn(
          "flex w-full items-center justify-center gap-2 rounded-os-item px-4 py-2.5 text-sm font-semibold disabled:pointer-events-none disabled:opacity-70",
          primary ? "bg-os-id-cta text-os-id-chip hover:bg-os-id-cta-hover" : "bg-os-id-chip/80 text-os-id-chip-ink hover:bg-os-id-chip-hover",
          ID_CARD_PRESSABLE,
        )}
      >
        <Icon className="size-4" aria-hidden />
        {done ? copy.sentLabel : copy.label}
      </button>
      {state.state === "cooldown" && <p className="text-xs text-os-id-sub">{cooldownCopy(kind, state.opensAt)}</p>}
      {error && <p className="text-xs text-destructive">{error}</p>}
    </div>
  );
}

export function ProfileRequestCta({
  openTo,
  firstName,
  requests,
}: {
  openTo: { coffeeChats: boolean; resumeReviews: boolean };
  firstName: string;
  requests: RequestsBetween;
}) {
  const hasHistory = requests.history.length > 0;
  if (!(openTo.coffeeChats || openTo.resumeReviews || hasHistory)) return null;
  return (
    <div className="flex flex-col gap-2">
      {openTo.coffeeChats && <CardRequest kind="CoffeeChat" firstName={firstName} state={requests.coffeeChat} primary />}
      {openTo.resumeReviews && (
        <CardRequest kind="ResumeReview" firstName={firstName} state={requests.resumeReview} primary={!openTo.coffeeChats} />
      )}
      {hasHistory && <RequestHistory entries={requests.history} firstName={firstName} />}
    </div>
  );
}
