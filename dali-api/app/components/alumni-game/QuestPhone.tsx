import { useEffect, useRef, useState } from "react";
import {
  QUEST_FIELDS,
  filledCount,
  nextQuestField,
  questPercent,
  renderQuestion,
  choiceLabel,
  questWrapUp,
  profileFields,
  type ChoiceFieldKey,
  type QuestFieldKey,
  type QuestionContext,
  type QuestProfile,
  type RolesRound,
} from "~/alumni/lib/quest";
import { QuestChoices, hasChoiceUi, type ChoiceValue } from "~/components/alumni-game/QuestChoices";
import { TextInput } from "~/components/ui/TextInput";
import type { WorthALookItem } from "~/alumni/lib/alumni-onboarding";
import {
  isDuplicate,
  toSavePayload,
  type ImportedJob,
} from "~/members/lib/work-history-import";
import { formatMonth } from "~/members/lib/work-experience";

export const RESUME_BAR_CAP = 90;
export const RESUME_BAR_MS = 12_000;
export const RESUME_LONG_WAIT_MS = 20_000;

export function resumeBarPercent(elapsedMs: number, done: boolean): number {
  if (done) return 100;
  return Math.min(RESUME_BAR_CAP, Math.round((elapsedMs / RESUME_BAR_MS) * RESUME_BAR_CAP));
}

export function fileSizeLabel(bytes: number): string {
  return bytes >= 1024 * 1024 ? `${(bytes / (1024 * 1024)).toFixed(1)} MB` : `${Math.max(1, Math.round(bytes / 1024))} KB`;
}

export function jobLine(job: ImportedJob): string {
  const when = job.startMonth ? formatMonth(job.startMonth) : job.startYear ? String(job.startYear) : "";
  const end = job.current ? "" : job.endMonth ? formatMonth(job.endMonth) : job.endYear ? String(job.endYear) : "";
  const years = job.current
    ? when
      ? `${when} to now`
      : "now"
    : when && end
      ? `${when} to ${end}`
      : end
        ? `until ${end}`
        : when
          ? `from ${when}`
          : "";
  return `${job.position} at ${job.company}${years ? `, ${years}` : ""}`;
}

const RESUME_ERRORS: Record<string, string> = {
  quota: "aah I've hit the daily limit for reading resumes!  you can type it instead, or try again tomorrow",
  rate: "that's a lot of resumes in a row!  type it instead, or try again in a few minutes",
  ai_unavailable: "hmm I can't read resumes right now!  you can type it instead",
  failed: "hmm I couldn't read any jobs from that!  you can type it instead",
};

type ResumeReview = {
  jobs: ImportedJob[];
  duplicates: boolean[];
  mode: "ask" | "some";
  picked: boolean[];
};

export type ChatMessage = { from: "tim" | "you"; text: string };

type QuestResponse = {
  ok?: boolean;
  percent?: number;
  profile?: QuestProfile;
  say?: string | null;
  messages?: ChatMessage[];
  awaitingCode?: string;
  rolesRound?: RolesRound | null;
  imported?: number;
  error?: string;
};

async function postQuest(body: Record<string, unknown>): Promise<QuestResponse> {
  try {
    const res = await fetch("/api/alumni-game/quest", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
    return (await res.json()) as QuestResponse;
  } catch {
    return { error: "hmm i think i lost signal, try that again?" };
  }
}

export function QuestPhone({
  userId,
  profile: initialProfile,
  ctx,
  accepted,
  messages,
  appendMessages,
  onAccepted,
  onProfileChange,
  onClose,
  worthALook = [],
  exitTo = "/",
  onLeave,
  onRoundChange,
  onAwaitingCodeChange,
}: {
  userId: string;
  profile: QuestProfile;
  ctx?: QuestionContext;
  accepted: boolean;
  messages: ChatMessage[];
  appendMessages: (ms: ChatMessage[]) => void;
  onAccepted: () => void;
  onProfileChange: (profile: QuestProfile) => void;
  onClose: () => void;
  worthALook?: WorthALookItem[];
  exitTo?: string;
  onLeave?: (to: string, from: Element | null) => void;
  onRoundChange?: (round: RolesRound | null) => void;
  onAwaitingCodeChange?: (address: string | null) => void;
}) {
  const [profile, setProfile] = useState(initialProfile);
  const [asking, setAsking] = useState<QuestFieldKey | null>(null);
  const [input, setInput] = useState("");
  const [busy, setBusy] = useState(false);
  const [typing, setTyping] = useState(false);
  const [awaitingCode, setAwaitingCodeState] = useState<string | null>(() =>
    nextQuestField(initialProfile)?.key === "email" ? (ctx?.pendingEmailCode ?? null) : null,
  );
  const setAwaitingCode = (address: string | null) => {
    setAwaitingCodeState(address);
    onAwaitingCodeChange?.(address);
  };
  const [round, setRoundState] = useState<RolesRound | null>(ctx?.rolesRound ?? null);
  const setRound = (next: RolesRound | null) => {
    setRoundState(next);
    onRoundChange?.(next);
  };
  const lastAsked = useRef<QuestFieldKey | null>(null);
  const [reading, setReading] = useState<{ startedAt: number; done: boolean } | null>(null);
  const [review, setReview] = useState<ResumeReview | null>(null);
  const [tick, setTick] = useState(0);
  const fileRef = useRef<HTMLInputElement>(null);
  const logRef = useRef<HTMLDivElement>(null);
  const started = useRef(false);

  const percent = questPercent(profile);
  const barPercent = reading ? resumeBarPercent(Date.now() - reading.startedAt, reading.done) : 0;
  const progressLabel =
    round?.phase === "project"
      ? `Roles ${round.total - round.projects.length + 1} of ${round.total}`
      : `Questions ${filledCount(profile)} of ${profileFields(profile).length}`;
  const tim = (text: string) => appendMessages([{ from: "tim", text }]);

  const askNext = (p: QuestProfile, silent = false) => {
    const next = nextQuestField(p);
    setAsking(next?.key ?? null);
    if (silent) return;
    if (next) {
      tim(renderQuestion(next, ctx, p));
    } else {
      tim(questWrapUp(ctx));
    }
  };

  useEffect(() => {
    if (!accepted || started.current) return;
    started.current = true;
    if (messages.length > 0) {
      // Picking up where we left off: the transcript already says it all.
      setAsking(nextQuestField(initialProfile)?.key ?? null);
      return;
    }
    // Accepted before transcripts existed: greet locally.
    if (questPercent(initialProfile) >= 100) {
      tim(ctx?.member ? "your profile is all set, so you're good to go!" : "your profile is all set!  thanks again, enjoy the lab!");
      return;
    }
    tim(ctx?.member ? "let's get your profile filled in!" : "so glad we're catching up!  let's get your profile filled in");
    askNext(initialProfile);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [accepted]);

  useEffect(() => {
    if (lastAsked.current !== null) {
      setTyping(false);
      setAwaitingCode(null);
    }
    lastAsked.current = asking;
  }, [asking]);

  useEffect(() => {
    if (!reading || reading.done) return;
    const timer = setInterval(() => setTick((t) => t + 1), 400);
    return () => clearInterval(timer);
  }, [reading]);

  useEffect(() => {
    logRef.current?.scrollTo({ top: logRef.current.scrollHeight });
  }, [messages, busy]);

  async function accept() {
    setBusy(true);
    const res = await postQuest({ intent: "accept" });
    setBusy(false);
    if (res.error) {
      tim(res.error);
      return;
    }
    if (res.messages) appendMessages(res.messages);
    if (res.profile) setAsking(nextQuestField(res.profile)?.key ?? null);
    started.current = true;
    onAccepted();
  }

  async function answer(raw: string) {
    const value = raw.trim();
    const field = QUEST_FIELDS.find((f) => f.key === asking);
    if (!value || !field || busy) return;
    appendMessages([{ from: "you", text: value }]);
    setInput("");
    setBusy(true);
    const res = await postQuest({
      intent: "answer",
      field: field.key,
      value,
      history: [...messages.slice(-10), { from: "you", text: value }],
    });
    setBusy(false);
    if (res.error || !res.profile) {
      tim(res.error ?? "hmm that didn't go through, try again?");
      return;
    }
    setProfile(res.profile);
    onProfileChange(res.profile);
    setRound(res.rolesRound ?? null);
    if (res.rolesRound && res.say) {
      tim(res.say);
      setAsking("history");
      setTyping(false);
    } else if (res.awaitingCode && res.say) {
      tim(res.say);
      setAwaitingCode(res.awaitingCode);
    } else if (res.say) {
      tim(res.say);
      askNext(res.profile, true);
    } else {
      askNext(res.profile);
    }
  }

  function applyChoiceResponse(res: QuestResponse) {
    if (res.error || !res.profile) {
      tim(res.error ?? "hmm that didn't go through, try again?");
      return;
    }
    setProfile(res.profile);
    onProfileChange(res.profile);
    if (res.say) tim(res.say);
    setAwaitingCode(res.awaitingCode ?? null);
    setRound(res.rolesRound ?? null);
    if (res.rolesRound) {
      setAsking("history");
      return;
    }
    if (!res.awaitingCode) askNext(res.profile, Boolean(res.say));
  }

  async function choose(field: ChoiceFieldKey, value: ChoiceValue, roleLabel?: string) {
    if (busy) return;
    appendMessages([{ from: "you", text: choiceLabel(field, value, roleLabel, ctx?.record?.[field as QuestFieldKey]) }]);
    setBusy(true);
    const res = await postQuest({ intent: "choose", field, value });
    setBusy(false);
    applyChoiceResponse(res);
  }

  async function confirmCode(address: string, code: string) {
    if (busy) return;
    appendMessages([{ from: "you", text: "code entered" }]);
    setBusy(true);
    const res = await postQuest({ intent: "confirm-email", address, code });
    setBusy(false);
    if (res.error || !res.profile) {
      tim(res.error ?? "hmm that didn't go through, try again?");
      return;
    }
    applyChoiceResponse(res);
  }

  function typeInstead(you: string, reply: string) {
    appendMessages([
      { from: "you", text: you },
      { from: "tim", text: reply },
    ]);
    setAwaitingCode(null);
    setTyping(true);
  }

  function pickResume() {
    if (busy || reading) return;
    fileRef.current?.click();
  }

  async function readResume(file: File | undefined) {
    if (!file) return;
    if (!file.name.toLowerCase().endsWith(".pdf")) {
      tim("I can only read pdfs, so save the resume as a pdf and try again, or type it instead");
      return;
    }
    appendMessages([{ from: "you", text: `${file.name} (${fileSizeLabel(file.size)})` }, { from: "tim", text: "reading it now" }]);
    setReading({ startedAt: Date.now(), done: false });
    const body = new FormData();
    body.set("file", file);
    body.set("extract", "1");
    type Extracted = { jobs?: ImportedJob[]; extractError?: string; error?: string };
    let data: Extracted | null;
    try {
      const res = await fetch(`/api/members/${userId}/resume`, { method: "POST", body });
      data = (await res.json().catch(() => null)) as Extracted | null;
      if (!res.ok) data = { error: data?.error ?? "that didn't upload" };
    } catch {
      data = { error: "hmm I think I lost signal" };
    }
    setReading((r) => (r ? { ...r, done: true } : r));
    setTimeout(() => setReading(null), 400);
    if (!data || data.error) {
      tim(`${data?.error ?? "hmm that didn't go through"}.  you can type it instead`);
      return;
    }
    if (data.extractError) {
      tim(RESUME_ERRORS[data.extractError] ?? RESUME_ERRORS.failed);
      return;
    }
    const jobs = data.jobs ?? [];
    if (jobs.length === 0) {
      tim(RESUME_ERRORS.failed);
      return;
    }
    const existing = (ctx?.jobs ?? []).map((j) => ({ company: j.company, startMonth: j.startMonth }));
    const duplicates = jobs.map((j) => isDuplicate(j, existing));
    const fresh = duplicates.filter((d) => !d).length;
    const lines = jobs.map((j, i) => `• ${jobLine(j)}${duplicates[i] ? " (already on your profile)" : ""}`).join("\n");
    if (fresh === 0) {
      tim(`I found ${jobs.length === 1 ? "one job" : `${jobs.length} jobs`}, and they're all on your profile already:\n${lines}`);
      return;
    }
    tim(`I found ${jobs.length === 1 ? "one job" : `${jobs.length} jobs`}:\n${lines}\nwant me to add ${fresh === 1 ? "the new one" : fresh === 2 ? "both new ones" : `all ${fresh} new ones`}?`);
    setReview({ jobs, duplicates, mode: "ask", picked: jobs.map((_, i) => !duplicates[i]) });
  }

  async function addJobs(indexes: number[]) {
    if (!review || busy) return;
    const chosen = indexes.map((i) => review.jobs[i]);
    appendMessages([{ from: "you", text: `add ${chosen.length}` }]);
    setBusy(true);
    const res = await postQuest({ intent: "import-jobs", jobs: chosen.map(toSavePayload) });
    setBusy(false);
    if (res.error || !res.profile) {
      tim(res.error ?? "hmm that didn't go through, try again?");
      return;
    }
    setReview(null);
    setProfile(res.profile);
    onProfileChange(res.profile);
    tim(`added ${chosen.length === 1 ? "that job" : `${chosen.length} jobs`} to your profile!`);
    askNext(res.profile, false);
  }

  function declineJobs() {
    appendMessages([{ from: "you", text: "none of them" }, { from: "tim", text: "no problem!  you can type it instead" }]);
    setReview(null);
    setTyping(true);
  }

  async function skip() {
    if (!asking || busy) return;
    if (QUEST_FIELDS.find((f) => f.key === asking)?.required) return;
    appendMessages([{ from: "you", text: "Skip that one" }]);
    setBusy(true);
    const res = await postQuest({ intent: "skip", field: asking });
    setBusy(false);
    if (res.error || !res.profile) {
      tim(res.error ?? "hmm that didn't go through, try again?");
      return;
    }
    setProfile(res.profile);
    onProfileChange(res.profile);
    if (res.say) tim(res.say);
    askNext(res.profile, true);
  }

  return (
    <aside className="ag-phone" aria-label="Phone">
      <div className="ag-phone-notch" />
      <header className="ag-phone-header">
        <span className="ag-phone-contact">Tim</span>
        <button type="button" className="ag-phone-close" onClick={onClose} aria-label="Put phone away">
          ✕
        </button>
      </header>
      <div className="ag-phone-progress" role="meter" aria-valuenow={percent} aria-valuemin={0} aria-valuemax={100} aria-label="Profile completion">
        <div className="ag-phone-progress-bar" style={{ width: `${percent}%` }} />
        <span className="ag-phone-progress-label">{progressLabel}</span>
      </div>
      {accepted ? (
        <>
          <div className="ag-phone-log" ref={logRef}>
            {messages.map((m, i) => (
              <p key={i} className="ag-msg" data-from={m.from}>
                {m.text}
              </p>
            ))}
            {!asking && worthALook.length > 0 ? (
              <div className="ag-cards">
                {worthALook.map((item) => (
                  <a
                    key={item.title}
                    href={item.to}
                    className="ag-msg-card"
                    onClick={(e) => {
                      if (!onLeave) return;
                      e.preventDefault();
                      onLeave(item.to, e.currentTarget);
                    }}
                  >
                    <strong>{item.title}</strong>
                    <span>{item.detail}</span>
                  </a>
                ))}
              </div>
            ) : null}
            {busy ? (
              <p className="ag-msg" data-from="tim">
                ...
              </p>
            ) : null}
            {reading ? (
              <div
                className="ag-resume-bar"
                role="progressbar"
                aria-label="Reading your resume"
                aria-valuenow={barPercent}
                aria-valuemin={0}
                aria-valuemax={100}
              >
                <i style={{ width: `${barPercent}%` }} />
              </div>
            ) : null}
            {reading && !reading.done && tick >= 0 && Date.now() - reading.startedAt > RESUME_LONG_WAIT_MS ? (
              <p className="ag-msg" data-from="tim">
                still reading, longer ones take a bit
              </p>
            ) : null}
          </div>
          <input
            ref={fileRef}
            type="file"
            accept=".pdf,application/pdf"
            aria-label="Attach a resume"
            className="sr-only"
            onChange={(e) => {
              void readResume(e.target.files?.[0]);
              e.target.value = "";
            }}
          />
          {!asking ? (
            <div className="ag-choices" role="group" aria-label="Quick replies">
              <div className="ag-choices-list">
                <button type="button" className="ag-choice" onClick={onClose}>
                  keep exploring the lab
                </button>
                <button
                  type="button"
                  className="ag-choice"
                  data-primary="true"
                  onClick={(e) => (onLeave ? onLeave(exitTo, e.currentTarget) : window.location.assign(exitTo))}
                >
                  go to DALI OS
                </button>
              </div>
            </div>
          ) : null}
          {review ? (
            <div className="ag-choices" role="group" aria-label="Quick replies">
              {review.mode === "ask" ? (
                <div className="ag-choices-list">
                  <button
                    type="button"
                    className="ag-choice"
                    data-primary="true"
                    disabled={busy}
                    onClick={() => addJobs(review.jobs.flatMap((_, i) => (review.duplicates[i] ? [] : [i])))}
                  >
                    {(() => {
                      const n = review.duplicates.filter((d) => !d).length;
                      return n === 1 ? "add it" : n === 2 ? "add both" : `add all ${n}`;
                    })()}
                  </button>
                  {review.duplicates.filter((d) => !d).length > 1 ? (
                    <button type="button" className="ag-choice" disabled={busy} onClick={() => setReview({ ...review, mode: "some" })}>
                      only some of them
                    </button>
                  ) : null}
                  <button type="button" className="ag-choice" disabled={busy} onClick={declineJobs}>
                    none of them
                  </button>
                </div>
              ) : (
                <>
                  <div className="ag-choices-scroll">
                    <div className="ag-choices-column">
                      {review.jobs.map((job, i) => (
                        <button
                          key={job.key}
                          type="button"
                          className="ag-choice"
                          aria-pressed={review.picked[i]}
                          disabled={review.duplicates[i]}
                          onClick={() =>
                            setReview({ ...review, picked: review.picked.map((p, j) => (j === i ? !p : p)) })
                          }
                        >
                          <span className="ag-choice-row">
                            <span>{jobLine(job)}</span>
                            <span>{review.duplicates[i] ? "on profile" : review.picked[i] ? "on" : "off"}</span>
                          </span>
                        </button>
                      ))}
                    </div>
                  </div>
                  <div className="ag-choices-pinned">
                    <button
                      type="button"
                      className="ag-choice"
                      data-primary="true"
                      disabled={busy || review.picked.filter(Boolean).length === 0}
                      onClick={() => addJobs(review.picked.flatMap((p, i) => (p ? [i] : [])))}
                    >
                      {`add ${review.picked.filter(Boolean).length}`}
                    </button>
                  </div>
                </>
              )}
            </div>
          ) : null}
          {!review && asking && hasChoiceUi(asking, ctx) && (!typing || awaitingCode || round) ? (
            <QuestChoices
              key={asking}
              onAttach={pickResume}
              field={asking}
              ctx={ctx}
              busy={busy}
              awaitingCode={awaitingCode}
              round={round}
              onChoose={choose}
              onConfirmCode={confirmCode}
              onResendCode={(address) => answer(address)}
              onTypeInstead={typeInstead}
              onNote={(you, reply) =>
                appendMessages([
                  { from: "you", text: you },
                  { from: "tim", text: reply },
                ])
              }
              onSkip={QUEST_FIELDS.find((f) => f.key === asking)?.required ? undefined : skip}
            />
          ) : null}
          {!review && asking && (!hasChoiceUi(asking, ctx) || typing) && !awaitingCode && !round ? (
            <form
              className="ag-phone-input"
              onSubmit={(e) => {
                e.preventDefault();
                answer(input);
              }}
            >
              <TextInput
                value={input}
                onChange={(e) => setInput(e.target.value)}
                placeholder={QUEST_FIELDS.find((f) => f.key === asking)?.placeholder}
                aria-label="Your reply"
                autoComplete="off"
                autoFocus
                disabled={Boolean(reading)}
              />
              {asking === "work" || asking === "pastWork" ? (
                <button type="button" onClick={pickResume} disabled={busy}>
                  Attach a resume
                </button>
              ) : null}
              <button type="submit" disabled={busy || Boolean(reading) || input.trim() === ""}>
                Send
              </button>
              {QUEST_FIELDS.find((f) => f.key === asking)?.required ? null : (
                <button type="button" onClick={skip} disabled={busy}>
                  Skip
                </button>
              )}
            </form>
          ) : null}
        </>
      ) : (
        <div className="ag-phone-offer">
          <p className="ag-msg" data-from="tim">
            hi!  I wanted to reach out and welcome you back to DALI!  answer a few questions and
            I'll fill in your alumni profile as we go, deal?
          </p>
          <div className="ag-phone-offer-actions">
            <button type="button" onClick={accept} disabled={busy}>
              Accept quest
            </button>
            <button type="button" onClick={onClose} disabled={busy}>
              Maybe later
            </button>
          </div>
        </div>
      )}
    </aside>
  );
}
