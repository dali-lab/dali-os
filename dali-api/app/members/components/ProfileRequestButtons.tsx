import { Coffee, FileText } from "lucide-react";
import { useFetcher } from "react-router";
import { useDialog } from "~/components/ui/dialog";
import { cn } from "~/lib/cn";
import { ID_CARD_PRESSABLE } from "./ProfileIdCard";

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
  /** The first ask is the solid button; any after it take the card's quiet style. */
  primary: boolean;
}) {
  const { copy, done, send, error } = useRequest(kind, firstName, sent);
  const Icon = copy.icon;
  return (
    <div className="flex flex-col gap-1">
      <button
        type="button"
        onClick={() => void send()}
        disabled={done}
        className={cn(
          "flex w-full items-center justify-center gap-2 rounded-os-item px-4 py-2.5 text-sm font-semibold disabled:opacity-70",
          primary ? "bg-os-id-cta text-os-id-chip hover:opacity-90" : "bg-os-id-chip/80 text-os-id-chip-ink hover:bg-os-id-chip",
          ID_CARD_PRESSABLE,
        )}
      >
        <Icon className="size-4" aria-hidden />
        {done ? copy.sentLabel : copy.label}
      </button>
      {error && <p className="text-xs text-destructive">{error}</p>}
    </div>
  );
}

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
      {openTo.coffeeChats && <CardRequest kind="CoffeeChat" firstName={firstName} sent={coffeeChatSent} primary />}
      {openTo.resumeReviews && (
        <CardRequest kind="ResumeReview" firstName={firstName} sent={resumeReviewSent} primary={!openTo.coffeeChats} />
      )}
    </div>
  );
}
