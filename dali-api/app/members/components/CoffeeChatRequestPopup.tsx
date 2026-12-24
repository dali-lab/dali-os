import { useEffect, useId, useRef, useState } from "react";
import { Link, useFetcher, useLocation } from "react-router";
import { Check, Copy } from "lucide-react";
import { Modal, ModalHeader } from "~/components/Modal";
import { Avatar } from "~/components/ui/Avatar";
import { Button, buttonClasses } from "~/components/ui/Button";
import { notifyTasksChanged } from "~/components/RsvpButtons";
import { useToast } from "~/components/ui/toast";
import {
  KIND_HEADINGS,
  POPUP_SEEN_KEY,
  popupLine,
  shouldShowRequestPopup,
  type CoffeeChatKind,
} from "~/members/lib/coffee-chat";
import { DeclineStep, declineTitle } from "./CoffeeChatDecline";
import { CoinBadge } from "~/components/alumni-game/CoinBadge";

export type PopupRequest = {
  id: string;
  kind: CoffeeChatKind;
  sender: {
    id: string;
    name: string;
    firstName: string;
    photoUrl: string | null;
    classYear: number | null;
    role: string | null;
  };
};

type Step = "ask" | "accepted" | "decline";
type AnswerResult = { error?: string; email?: string | null } | null;

function readSeen(): string | null {
  try {
    return localStorage.getItem(POPUP_SEEN_KEY);
  } catch {
    return null;
  }
}

function writeSeen(key: string) {
  try {
    localStorage.setItem(POPUP_SEEN_KEY, key);
  } catch {
    // The popup just shows again on the next page load.
  }
}

export function CoffeeChatRequestPopup() {
  const { pathname } = useLocation();
  const waiting = useFetcher<{ sessionKey: string; requests: PopupRequest[] }>();
  const answerer = useFetcher<AnswerResult>();
  const toast = useToast();
  const titleId = useId();
  const [queue, setQueue] = useState<PopupRequest[]>([]);
  const [index, setIndex] = useState(0);
  const [step, setStep] = useState<Step>("ask");
  const [email, setEmail] = useState<string | null>(null);
  const [open, setOpen] = useState(false);
  const started = useRef(false);
  const pendingAnswer = useRef<"accept" | "decline" | null>(null);

  useEffect(() => {
    if (started.current || pathname.startsWith("/coffee-chats/")) return;
    started.current = true;
    waiting.load("/api/coffee-chats/waiting");
  }, [pathname, waiting]);

  useEffect(() => {
    const data = waiting.data;
    if (!data) return;
    const show = shouldShowRequestPopup({
      waiting: data.requests.length,
      sessionKey: data.sessionKey,
      seenSessionKey: readSeen(),
    });
    if (!show) return;
    writeSeen(data.sessionKey);
    setQueue(data.requests);
    setIndex(0);
    setStep("ask");
    setOpen(true);
  }, [waiting.data]);

  const busy = answerer.state !== "idle";
  const current = queue[index];

  const next = () => {
    if (index + 1 < queue.length) {
      setIndex(index + 1);
      setStep("ask");
    } else {
      setOpen(false);
    }
  };

  useEffect(() => {
    if (busy || !pendingAnswer.current) return;
    const answered = pendingAnswer.current;
    pendingAnswer.current = null;
    if (answerer.data?.error) return;
    notifyTasksChanged();
    if (answered === "accept") {
      setEmail(answerer.data?.email ?? null);
      setStep("accepted");
    } else if (index + 1 < queue.length) {
      setIndex(index + 1);
      setStep("ask");
    } else {
      setOpen(false);
    }
  }, [busy, answerer.data, index, queue.length]);

  if (!open || !current) return null;
  const { sender } = current;

  const answer = (value: "accept" | "decline", reason?: string) => {
    pendingAnswer.current = value;
    answerer.submit(reason ? { answer: value, reason } : { answer: value }, {
      method: "post",
      action: `/coffee-chats/${current.id}`,
    });
  };

  const close = () => {
    if (busy) return;
    if (step === "decline") setStep("ask");
    else if (step === "accepted") next();
    else setOpen(false);
  };

  const title =
    step === "decline"
      ? declineTitle(sender.firstName)
      : step === "accepted"
        ? `${KIND_HEADINGS[current.kind]} with ${sender.name}`
        : `${KIND_HEADINGS[current.kind]} request`;
  const counter = step === "ask" && queue.length > 1 ? `${index + 1} of ${queue.length}` : undefined;
  const roleLine = [sender.classYear ? `'${String(sender.classYear).slice(-2)}` : null, sender.role]
    .filter(Boolean)
    .join(", ");

  return (
    <Modal open onClose={close} labelledBy={titleId}>
      <ModalHeader titleId={titleId} title={title} subtitle={counter} onClose={close} />

      {step === "ask" && (
        <>
          <div className="flex items-center gap-3 rounded-os-card bg-os-card p-3 border border-os-container">
            <Avatar photoUrl={sender.photoUrl} name={sender.name} size="lg" />
            <div className="min-w-0 flex-1">
              <p className="truncate text-sm font-semibold text-foreground">{sender.name}</p>
              {roleLine && <p className="truncate text-xs text-os-grey">{roleLine}</p>}
            </div>
            <Link to={`/members/${sender.id}`} className="text-xs font-medium text-os-accent hover:underline">
              Profile
            </Link>
          </div>
          <p className="mt-4 text-sm text-foreground">{popupLine(current.kind, sender.firstName)}</p>
          {answerer.data?.error && <p className="mt-3 text-xs text-destructive">{answerer.data.error}</p>}
          <div className="mt-6 flex items-center justify-end gap-2 max-md:flex-wrap">
            <CoinBadge reason={current.kind === "ResumeReview" ? "resume_review" : "coffee_chat"} />
            <Button variant="ghost" onClick={() => setOpen(false)} disabled={busy}>
              Not now
            </Button>
            <Button variant="secondary" onClick={() => setStep("decline")} disabled={busy}>
              Decline
            </Button>
            <Button onClick={() => answer("accept")} disabled={busy}>
              Accept
            </Button>
          </div>
        </>
      )}

      {step === "accepted" && (
        <>
          <p className="text-sm text-foreground">
            {sender.firstName} gets a notification that the request was accepted. The next step is an email to set a time.
          </p>
          {email && (
            <div className="mt-4 flex items-center justify-between gap-3 rounded-os-card bg-os-card px-3 py-2 border border-os-container">
              <span className="min-w-0 truncate text-sm text-foreground">{email}</span>
              <Button
                size="xs"
                variant="secondary"
                onClick={() => {
                  void navigator.clipboard?.writeText(email).then(() => toast.success("Email copied."));
                }}
              >
                <Copy className="h-3.5 w-3.5" aria-hidden />
                Copy
              </Button>
            </div>
          )}
          <div className="mt-6 flex items-center justify-end gap-2 max-md:flex-wrap">
            <Button variant="secondary" onClick={next}>
              <Check className="h-3.5 w-3.5" aria-hidden />
              Close
            </Button>
            {email && (
              <a href={`mailto:${email}`} className={buttonClasses("primary", "md")}>
                Email {sender.firstName}
              </a>
            )}
          </div>
        </>
      )}

      {step === "decline" && (
        <DeclineStep
          firstName={sender.firstName}
          busy={busy}
          error={answerer.data?.error}
          onBack={() => setStep("ask")}
          onDecline={(reason) => answer("decline", reason)}
        />
      )}
    </Modal>
  );
}
