import { useEffect, useRef, useState } from "react";
import { useFetcher, useFormAction } from "react-router";
import { useToast } from "~/components/ui/toast";
import { sameContent } from "~/journeys/lib/journey";
import { initialWork } from "~/journeys/lib/studio";
import type { LabSubmission } from "~/journeys/lib/studio.server";
import type { StudioLab, StudioWork, SubmissionStatus } from "~/journeys/lib/studio-types";
import { isWorkLocked, StudioLabView } from "./StudioLabView";

const SAVE_DELAY_MS = 800;
const OFFLINE_RETRY_MS = 5000;

type ActionResult = { ok: boolean; offline?: boolean; error?: string };
type LabFields = { work: StudioWork; selfChecks: Record<string, boolean> };

/**
 * The learner's own whiteboard or document lab. Work autosaves to the module
 * route; submitting sends it to the journey's mentors, and the server re-runs
 * the checks before accepting it. In a preview nothing is sent, and
 * submitting approves at once since no mentor will review it.
 */
export function LearnerStudioLab({
  studio,
  moduleId,
  submission,
  preview = false,
  title,
  subtitle,
  isCompleted,
  onComplete,
  completeLabel,
  onExit,
}: {
  studio: StudioLab;
  moduleId: string;
  submission: LabSubmission | null;
  preview?: boolean;
  title: string;
  subtitle: string;
  isCompleted: boolean;
  onComplete: () => void;
  completeLabel: string;
  onExit: () => void;
}) {
  const toast = useToast();
  const action = useFormAction();
  const saver = useFetcher<ActionResult>();
  const actor = useFetcher<ActionResult>();
  const [work, setWork] = useState<StudioWork>(() => submission?.work ?? initialWork(studio));
  const [selfChecks, setSelfChecks] = useState<Record<string, boolean>>(() => submission?.selfChecks ?? {});
  const [status, setStatus] = useState<SubmissionStatus>(submission?.status ?? "in-progress");
  const [workKey, setWorkKey] = useState(0);
  const current = useRef<LabFields>({ work, selfChecks });
  current.current = { work, selfChecks };
  const saved = useRef<LabFields>(current.current);
  const sent = useRef<LabFields | null>(null);
  const afterSave = useRef<(() => void) | null>(null);
  const answered = useRef<{ saver?: ActionResult; actor?: ActionResult; offline: boolean }>({ offline: false });
  const timer = useRef<number | undefined>(undefined);

  // A mentor's decision arrives through the loader; the learner's own edits never do.
  useEffect(() => {
    if (submission) setStatus(submission.status);
  }, [submission?.status]); // eslint-disable-line react-hooks/exhaustive-deps

  const save = (then?: () => void) => {
    window.clearTimeout(timer.current);
    if (then) afterSave.current = then;
    sent.current = current.current;
    void saver.submit(
      { intent: "lab-save", moduleId, work: JSON.stringify(current.current.work), selfChecks: JSON.stringify(current.current.selfChecks) },
      { method: "post", action },
    );
  };
  const unsent = () => !preview && !isWorkLocked(status) && !sameContent(current.current, sent.current ?? saved.current);
  const latest = useRef({ save, unsent });
  latest.current = { save, unsent };

  useEffect(() => {
    const res = saver.data;
    if (saver.state !== "idle" || !res || answered.current.saver === res) return;
    const wasOffline = answered.current.offline;
    answered.current.saver = res;
    answered.current.offline = Boolean(res.offline);
    const then = afterSave.current;
    afterSave.current = null;
    if (res.ok) {
      if (sent.current) saved.current = sent.current;
      sent.current = null;
      then?.();
      return;
    }
    sent.current = null;
    if (then || !res.offline || !wasOffline) {
      toast.error(res.error ?? (res.offline ? "Your work didn't save. Check your connection and try again." : "Your work didn't save. Try again."));
    }
  }, [saver.state, saver.data, toast]);

  useEffect(() => {
    if (saver.state !== "idle" || !saver.data?.offline) return;
    const retry = window.setTimeout(() => {
      if (latest.current.unsent()) latest.current.save();
    }, OFFLINE_RETRY_MS);
    return () => window.clearTimeout(retry);
  }, [saver.state, saver.data]);

  useEffect(() => {
    if (actor.state !== "idle" || !actor.data || answered.current.actor === actor.data) return;
    answered.current.actor = actor.data;
    if (actor.data.ok) return;
    toast.error(actor.data.error ?? "That didn't go through. Try again.");
    setStatus(submission?.status ?? "in-progress");
  }, [actor.state, actor.data, toast]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (!latest.current.unsent()) return;
    timer.current = window.setTimeout(() => latest.current.save(), SAVE_DELAY_MS);
    return () => window.clearTimeout(timer.current);
  }, [work, selfChecks]);

  // React Router drops the answer to a hidden kept tab's save, so it is sent again when the tab is shown.
  useEffect(() => {
    if (sent.current) latest.current.save();
    return () => {
      if (latest.current.unsent()) latest.current.save();
    };
  }, []);

  const toggleSelf = (id: string) => setSelfChecks((checks) => ({ ...checks, [id]: !checks[id] }));

  const submit = () => {
    if (preview) return setStatus("approved");
    save(() => {
      setStatus("submitted");
      void actor.submit({ intent: "lab-submit", moduleId }, { method: "post" });
    });
  };

  const reset = async () => {
    window.clearTimeout(timer.current);
    const start = initialWork(studio);
    saved.current = { work: start, selfChecks: {} };
    sent.current = null;
    afterSave.current = null;
    setWork(start);
    setSelfChecks({});
    setStatus("in-progress");
    setWorkKey((k) => k + 1);
    if (preview) return;
    await actor.submit({ intent: "lab-reset", moduleId }, { method: "post" });
  };

  const complete = () => {
    if (preview || isWorkLocked(status) || sameContent(current.current, saved.current)) return onComplete();
    save(onComplete);
  };

  return (
    <StudioLabView
      studio={studio}
      title={title}
      subtitle={subtitle}
      work={work}
      onWorkChange={(fn) => setWork(fn)}
      selfChecks={selfChecks}
      onToggleSelf={toggleSelf}
      status={status}
      mentorChecks={submission?.mentorChecks ?? {}}
      mentorNote={submission?.mentorNote}
      reviewerName={submission?.reviewerName}
      isCompleted={isCompleted}
      onSubmit={submit}
      onComplete={complete}
      completeLabel={completeLabel}
      onReset={reset}
      onExit={onExit}
      exitLabel="Lesson"
      workKey={workKey}
      busy={actor.state !== "idle"}
    />
  );
}
