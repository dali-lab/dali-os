import { useEffect, useMemo, useRef, useState } from "react";
import { Link, useLocation } from "react-router";
import {
  AppWindow,
  AlertCircle,
  ArrowRight,
  ArrowUp,
  AudioLines,
  BookOpen,
  Calendar,
  Check,
  ClipboardList,
  Clock,
  FileText,
  FolderKanban,
  GraduationCap,
  LifeBuoy,
  MessageCircle,
  ListTodo,
  Loader2,
  Sparkles,
  Square,
  UserRound,
  Users2,
  type LucideIcon,
} from "lucide-react";
import { PanelFrame } from "~/components/side-panel/PanelFrame";
import { PageBarPortal } from "~/components/shell/page-bar-slot";
import { Button } from "~/components/ui/Button";
import { Composer as MessageComposer } from "~/components/ui/Composer";
import { cn } from "~/lib/cn";
import type { SidePanel } from "~/lib/side-panel";
import { NEAR_LIMIT, sharedAskThread, type AskThread, type AskTurn } from "../thread";
import type { AskSourceKind, CitedSource } from "../sources";
import { AskAnswer } from "./AskAnswer";
import { pickStarters, type StarterIndex, type Starters } from "../starters";
import { useAskThread } from "./use-ask";
import { useStarterIndex } from "./use-starters";

const KIND: Record<AskSourceKind, { icon: LucideIcon; label: string }> = {
  document: { icon: FileText, label: "Document" },
  meeting: { icon: Calendar, label: "Meeting" },
  transcript: { icon: AudioLines, label: "Transcript" },
  task: { icon: ListTodo, label: "Task" },
  project: { icon: FolderKanban, label: "Project" },
  person: { icon: UserRound, label: "Person" },
  group: { icon: Users2, label: "Group" },
  education: { icon: GraduationCap, label: "Education" },
  form: { icon: ClipboardList, label: "Form" },
  guide: { icon: BookOpen, label: "Guide" },
  helpArticle: { icon: LifeBuoy, label: "Help" },
  page: { icon: AppWindow, label: "Page" },
};

const shortDate = (iso: string) =>
  new Intl.DateTimeFormat(undefined, { month: "short", day: "numeric" }).format(new Date(iso));

export function sourceMeta(source: Pick<CitedSource, "kind" | "date">): string {
  const label = KIND[source.kind]?.label ?? "Source";
  if (!source.date) return label;
  return `${label} · ${source.kind === "task" ? "due " : ""}${shortDate(source.date)}`;
}

export function resetTime(retryAt: number): string {
  return new Intl.DateTimeFormat(undefined, { hour: "numeric", minute: "2-digit" })
    .format(new Date(retryAt))
    .replace(":00", "");
}

export function footerNote(remaining: number | null): { count: string | null; note: string } {
  const note = "Written by AI from DALI docs, meetings and tasks.";
  if (remaining === null || remaining > NEAR_LIMIT || remaining <= 0) return { count: null, note };
  return { count: `${remaining} ${remaining === 1 ? "question" : "questions"} left today.`, note };
}

export default function AskPanel({
  panel,
  onClose,
  thread = sharedAskThread(),
  starterIndex,
}: {
  panel: SidePanel;
  onClose: () => void;
  thread?: AskThread;
  starterIndex?: StarterIndex | null;
}) {
  const { turns, remaining } = useAskThread(thread);
  const { pathname } = useLocation();
  const fetched = useStarterIndex(starterIndex === undefined);
  const starters = useMemo(() => pickStarters(pathname, starterIndex === undefined ? fetched : starterIndex), [pathname, starterIndex, fetched]);
  useEffect(() => {
    thread.setPage(starters.page);
    return () => thread.setPage(null);
  }, [thread, starters.page]);
  const busy = turns.some((t) => t.status === "running");
  const last = turns.at(-1);
  const limitedUntil = last?.status === "limited" && last.retryAt && last.retryAt > Date.now() ? last.retryAt : null;
  const endRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    endRef.current?.scrollIntoView?.({ block: "end" });
  }, [turns.length, last?.status]);

  return (
    <PanelFrame
      panel={panel}
      title="Ask DALI"
      onClose={onClose}
      footer={
        <Composer
          busy={busy}
          limitedUntil={limitedUntil}
          placeholder={composerPlaceholder(turns.length > 0, starters)}
          remaining={remaining}
          onAsk={(q) => void thread.ask(q)}
          onStop={() => thread.stop()}
        />
      }
    >
      {turns.length > 0 && (
        <PageBarPortal slot="actions">
          <Button variant="secondary" size="sm" onClick={() => thread.reset()}>
            Start over
          </Button>
        </PageBarPortal>
      )}
      <div className="flex flex-1 flex-col">
        {turns.length === 0 ? (
          <EmptyState starters={starters} onAsk={(q) => void thread.ask(q)} />
        ) : (
          <div className="flex flex-col gap-10 pt-6 md:px-4">
            {turns.map((turn) => (
              <Turn key={turn.id} turn={turn} onRetry={() => void thread.retry(turn.id)} />
            ))}
          </div>
        )}
        <div ref={endRef} />
      </div>
    </PanelFrame>
  );
}

export function composerPlaceholder(hasTurns: boolean, starters: Pick<Starters, "topic">): string {
  if (hasTurns) return "Ask a follow-up";
  return starters.topic ? `Ask about ${starters.topic}, or anything else` : "Ask about docs, meetings or tasks";
}

function StarterRow({ question, onAsk }: { question: string; onAsk: (question: string) => void }) {
  return (
    <button
      type="button"
      onClick={() => onAsk(question)}
      className="flex items-center gap-2.5 rounded-[10px] border border-os-container px-3 py-2.5 text-left text-sm leading-[18px] text-foreground transition-colors hover:bg-os-card-hover"
    >
      <ArrowRight className="h-3.5 w-3.5 shrink-0 text-os-accent" aria-hidden />
      <span className="flex-1">{question}</span>
    </button>
  );
}

function EmptyState({ starters, onAsk }: { starters: Starters; onAsk: (question: string) => void }) {
  if (starters.reading && starters.topic) {
    return (
      <div className="flex flex-1 flex-col gap-3.5 pt-4 md:px-4">
        <p className="flex items-center gap-1.5 self-start rounded-full bg-os-well px-2.5 py-1 text-xs font-semibold leading-4 text-os-grey">
          <FileText className="h-3 w-3" aria-hidden />
          Reading: {starters.reading}
        </p>
        <h2 className="pt-2 text-[18px] font-semibold leading-[22px] text-foreground">Questions about {starters.topic}</h2>
        <div className="flex flex-col gap-2">
          {starters.questions.map((question) => (
            <StarterRow key={question} question={question} onAsk={onAsk} />
          ))}
        </div>
        {starters.also && (
          <>
            <p className="pt-2.5 text-[11px] font-bold uppercase tracking-[0.08em] text-os-muted">Also</p>
            <button
              type="button"
              onClick={() => onAsk(starters.also as string)}
              className="flex items-center gap-2.5 rounded-os-item px-0.5 py-2 text-left text-sm leading-[18px] text-os-grey transition-colors hover:text-foreground"
            >
              <MessageCircle className="h-3.5 w-3.5 shrink-0" aria-hidden />
              {starters.also}
            </button>
          </>
        )}
      </div>
    );
  }
  return (
    <div className="flex flex-1 flex-col justify-end gap-7 pb-2 pt-10 md:px-4">
      <div className="flex flex-col gap-2">
        <span className="flex h-10 w-10 items-center justify-center rounded-[10px] bg-os-accent/15 text-os-accent">
          <Sparkles className="h-[22px] w-[22px]" aria-hidden />
        </span>
        <h2 className="pt-2 text-[26px] font-bold leading-[34px] tracking-[-0.015em] text-foreground">
          What do you want to know?
        </h2>
        <p className="text-[15px] leading-[23px] text-os-grey">
          Get a short answer from DALI docs, meetings and tasks, with a link to each source.
        </p>
      </div>
      <div className="flex flex-col gap-1.5">
        <p className="pb-1 text-[11px] font-bold uppercase tracking-[0.08em] text-os-muted">Try asking</p>
        {starters.questions.map((question) => (
          <StarterRow key={question} question={question} onAsk={onAsk} />
        ))}
      </div>
    </div>
  );
}

function Turn({ turn, onRetry }: { turn: AskTurn; onRetry: () => void }) {
  const thinking = turn.status === "running" && !turn.text;
  return (
    <section className="flex flex-col gap-5" aria-busy={turn.status === "running"}>
      <h2 className="text-[22px] font-bold leading-[30px] tracking-[-0.01em] text-foreground">{turn.question}</h2>
      {turn.steps.length > 0 && (
        <ul className="flex flex-col gap-1.5" aria-label="Steps">
          {turn.steps.map((step, i) => (
            <li
              key={i}
              className={cn(
                "flex items-center gap-2 text-[13px] leading-[18px]",
                step.done ? "text-os-muted" : "font-semibold text-os-accent",
              )}
            >
              {step.done ? (
                <Check className="h-3.5 w-3.5 text-os-green" aria-hidden />
              ) : (
                <Loader2 className="h-3.5 w-3.5 animate-spin motion-reduce:animate-none" aria-hidden />
              )}
              {step.label}
            </li>
          ))}
        </ul>
      )}
      {thinking && (
        <div className="flex flex-col gap-2.5" aria-hidden>
          <div className="h-3 w-[92%] rounded-md bg-os-well" />
          <div className="h-3 w-[78%] rounded-md bg-os-well" />
          <div className="h-3 w-[54%] rounded-md bg-os-well" />
        </div>
      )}
      {turn.text && <AskAnswer text={turn.text} sources={turn.sources} />}
      {turn.status === "stopped" && <p className="text-[13px] text-os-muted">Stopped.</p>}
      {turn.status === "limited" && turn.retryAt && (
        <div className="flex gap-3 rounded-os-card bg-os-card px-4 py-3.5" role="status">
          <Clock className="mt-0.5 h-[18px] w-[18px] shrink-0 text-os-amber" aria-hidden />
          <div className="flex flex-col gap-1">
            <p className="text-sm font-bold text-foreground">You've used today's questions</p>
            <p className="text-sm text-os-grey">
              You can ask again after {resetTime(turn.retryAt)}. Search still works as usual.
            </p>
          </div>
        </div>
      )}
      {turn.status === "error" && (
        <div
          className="flex flex-col gap-3 rounded-os-card border border-destructive/30 bg-destructive/5 px-4 py-3.5"
          role="alert"
        >
          <p className="flex items-center gap-2.5 text-sm font-bold text-foreground">
            <AlertCircle className="h-[18px] w-[18px] text-destructive" aria-hidden />
            {turn.error}
          </p>
          <div className="pl-7">
            <Button size="sm" onClick={onRetry}>
              Try again
            </Button>
          </div>
        </div>
      )}
      {turn.sources.length > 0 && <Sources sources={turn.sources} />}
    </section>
  );
}

function Sources({ sources }: { sources: CitedSource[] }) {
  return (
    <div className="flex flex-col gap-0.5 pt-1">
      <p className="pb-1.5 text-[11px] font-bold uppercase tracking-[0.08em] text-os-muted">Sources</p>
      <ol className="flex flex-col gap-0.5">
        {sources.map((source) => {
          const Icon = KIND[source.kind]?.icon ?? FileText;
          return (
            <li key={source.ref}>
              <Link
                to={source.url}
                className="flex items-center gap-3 rounded-os-item bg-os-card px-3 py-2.5 transition-colors hover:bg-os-card-hover"
              >
                <span className="flex h-[22px] w-[22px] shrink-0 items-center justify-center rounded-md bg-os-bg text-[11px] font-extrabold text-os-accent">
                  {source.n}
                </span>
                <Icon className="h-4 w-4 shrink-0 text-os-grey" aria-hidden />
                <span className="min-w-0 flex-1 truncate text-sm font-semibold text-foreground">{source.title}</span>
                <span className="shrink-0 text-[13px] text-os-muted">{sourceMeta(source)}</span>
              </Link>
            </li>
          );
        })}
      </ol>
    </div>
  );
}

function Composer({
  busy,
  limitedUntil,
  placeholder,
  remaining,
  onAsk,
  onStop,
}: {
  busy: boolean;
  limitedUntil: number | null;
  placeholder: string;
  remaining: number | null;
  onAsk: (question: string) => void;
  onStop: () => void;
}) {
  const [draft, setDraft] = useState("");
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const disabled = limitedUntil !== null;
  const canSend = !busy && !disabled && draft.trim().length > 0;
  const { count, note } = footerNote(remaining);

  useEffect(() => {
    inputRef.current?.focus();
  }, []);

  const send = () => {
    if (!canSend) return;
    onAsk(draft);
    setDraft("");
  };

  return (
    <div className="flex flex-col gap-2 pb-3 pt-3 md:px-4">
      <MessageComposer
        ref={inputRef}
        value={draft}
        onChange={setDraft}
        onSubmit={send}
        submitting={busy}
        disabled={disabled}
        maxLength={2000}
        ariaLabel="Your question"
        placeholder={disabled && limitedUntil ? `You can ask again after ${resetTime(limitedUntil)}` : placeholder}
        trailing={
          busy ? (
            <button
              type="button"
              onClick={onStop}
              className="flex h-[30px] shrink-0 items-center gap-1.5 rounded-os-item border border-os-container px-2.5 text-[13px] text-os-grey transition-colors hover:bg-os-hover"
            >
              <Square className="h-2.5 w-2.5 fill-current" aria-hidden />
              Stop
            </button>
          ) : (
            <button
              type="button"
              onClick={send}
              disabled={!canSend}
              aria-label="Ask"
              className="flex h-[30px] w-[30px] shrink-0 items-center justify-center rounded-os-item bg-os-accent text-os-bg transition-colors hover:bg-os-accent-hover disabled:bg-os-well disabled:text-os-container-hi"
            >
              <ArrowUp className="h-4 w-4" aria-hidden />
            </button>
          )
        }
      />
      <p className="text-center text-xs leading-4 text-os-muted">
        {count && <span className="font-bold text-os-amber">{count} </span>}
        {note}
      </p>
    </div>
  );
}
