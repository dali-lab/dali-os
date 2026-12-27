import { PageTitle } from "~/components/PageTitle";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Link, useFetcher, useNavigate, useSearchParams } from "react-router";
import { CheckCircle2, Lock } from "lucide-react";
import { useToast } from "~/components/ui/toast";
import { Z } from "~/components/ui/z";
import { CompletionDialog } from "~/journeys/components/CompletionDialog";
import { JourneyGround } from "~/journeys/components/JourneyGround";
import { LessonView } from "~/journeys/components/LessonView";
import { ModuleOutline, type ModuleView } from "~/journeys/components/ModuleOutline";
import { StatusChip } from "~/journeys/components/StatusChip";
import { PreviewBanner } from "~/journeys/components/PreviewBanner";
import { LabIDE } from "~/journeys/components/lab/LabIDE";
import { LearnerCodeLab } from "~/journeys/components/lab/LearnerCodeLab";
import { LearnerStudioLab } from "~/journeys/components/studio/LearnerStudioLab";
import { QuizView } from "~/journeys/components/quiz/QuizView";
import { ModuleSlides } from "~/journeys/components/ModuleSlides";
import type { LearnerJourneyLinks } from "~/journeys/components/JourneyMapView";
import {
  activityKey,
  getModuleStatus,
  hasLab,
  hasSlides,
  getNewlyUnlocked,
  journeyTitle,
  moduleTitle,
  slideCount,
  type ActivityKind,
} from "~/journeys/lib/journey";
import type { Journey, JourneyModule, Lab } from "~/journeys/lib/types";
import type { LabSite } from "~/journeys/lib/lab-site.server";
import type { LabSubmission } from "~/journeys/lib/studio.server";

function useProgressWriter(serverKeys: string[], preview: boolean) {
  const fetcher = useFetcher<{ ok: boolean; error?: string }>();
  const toast = useToast();
  const [pending, setPending] = useState<string[]>([]);
  useEffect(() => {
    if (!preview) setPending([]);
  }, [serverKeys, preview]);
  useEffect(() => {
    if (fetcher.state === "idle" && fetcher.data && !fetcher.data.ok) {
      toast.error(fetcher.data.error ?? "Your progress didn't save. Try again.");
      setPending([]);
    }
  }, [fetcher.state, fetcher.data, toast]);

  const completed = useMemo(() => new Set([...serverKeys, ...pending]), [serverKeys, pending]);
  const record = useCallback(
    (keys: string[]) => {
      setPending((p) => [...p, ...keys]);
      if (preview) return;
      const form = new FormData();
      form.set("intent", "complete");
      for (const k of keys) form.append("key", k);
      fetcher.submit(form, { method: "post" });
    },
    [fetcher, preview],
  );
  return { completed, record, saving: fetcher.state !== "idle" };
}

export interface JourneyModuleData {
  journey: Journey;
  module: JourneyModule;
  started: boolean;
  completed: string[];
  submission: LabSubmission | null;
  labSite: LabSite | null;
  preview: boolean;
}

export function JourneyModuleView({ data, links }: { data: JourneyModuleData; links: Pick<LearnerJourneyLinks, "base" | "edit"> }) {
  const { journey, module: mod, started, completed: serverKeys, submission, labSite, preview } = data;
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const { completed, record, saving } = useProgressWriter(serverKeys, preview);
  const [unlocked, setUnlocked] = useState<JourneyModule[] | null>(null);
  useEffect(() => setUnlocked(null), [mod.id]);
  const closeDialog = useCallback(() => setUnlocked(null), []);

  const [mounted, setMounted] = useState(false);
  useEffect(() => setMounted(true), []);

  const status = getModuleStatus(mod, completed, preview);
  const basePath = links.base;

  const starter = useFetcher();
  const startedRef = useRef(started);
  useEffect(() => {
    if (startedRef.current || status === "locked") return;
    startedRef.current = true;
    starter.submit({ intent: "start" }, { method: "post" });
  }, [status, starter]);

  const isCompleted = status === "completed";
  const slideTotal = slideCount(mod) ?? 0;
  const requested = params.get("view");
  const view: ModuleView =
    requested === "lab" && hasLab(mod)
      ? "lab"
      : requested === "quiz" && mod.quiz
        ? "quiz"
        : requested === "slides" && hasSlides(mod)
          ? "slides"
          : "lesson";
  const pageIndex = Math.min(Math.max(Number(params.get("page")) || 0, 0), Math.max(mod.pages.length - 1, 0));
  const slideIndex = Math.min(Math.max(Number(params.get("slide")) || 0, 0), Math.max(slideTotal - 1, 0));
  const labKey = activityKey(mod.id, "lab");
  const quizKey = activityKey(mod.id, "quiz");
  const labDone = isCompleted || completed.has(labKey);
  const quizDone = isCompleted || completed.has(quizKey);

  const setView = (next: ModuleView) =>
    setParams((prev) => {
      const p = new URLSearchParams(prev);
      if (next === "lesson") p.delete("view");
      else p.set("view", next);
      if (next !== "slides") p.delete("slide");
      return p;
    });
  const setPage = (index: number) =>
    setParams((prev) => {
      const p = new URLSearchParams(prev);
      p.set("page", String(index));
      p.delete("view");
      return p;
    });
  const setSlide = (index: number) =>
    setParams(
      (prev) => {
        const p = new URLSearchParams(prev);
        p.set("view", "slides");
        p.set("slide", String(index));
        return p;
      },
      { replace: true },
    );

  const completeModule = (alsoRecord: string[] = []) => {
    const doneBefore = new Set([...completed, ...alsoRecord]);
    setUnlocked(getNewlyUnlocked(journey, mod.id, doneBefore));
    record([...alsoRecord, mod.id]);
  };

  const finishActivity = (kind: ActivityKind) => {
    const key = activityKey(mod.id, kind);
    if (isCompleted) {
      if (!completed.has(key)) record([key]);
      navigate(basePath);
      return;
    }
    const done = new Set(completed).add(key);
    if (hasLab(mod) && !done.has(labKey)) {
      record([key]);
      setView("lab");
    } else if (mod.quiz && !done.has(quizKey)) {
      record([key]);
      setView("quiz");
    } else {
      completeModule(completed.has(key) ? [] : [key]);
    }
  };

  const prerequisites = mod.dependsOn
    .map((id) => journey.modules.find((m) => m.id === id))
    .filter((m): m is JourneyModule => Boolean(m));
  const journeyDone = journey.modules.every((m) => m.id === mod.id || completed.has(m.id));
  const afterSlides = hasLab(mod)
    ? { label: "Open the lab", onClick: () => setView("lab") }
    : mod.quiz
      ? { label: "Take the quiz", onClick: () => setView("quiz") }
      : { label: "Back to lesson", onClick: () => setView("lesson") };

  const codeLab = (lab: Lab) => ({
    lab,
    title: moduleTitle(mod),
    subtitle: `${journeyTitle(journey)}, lab`,
    isCompleted: labDone,
    onComplete: () => finishActivity("lab"),
    completeLabel: mod.quiz && !quizDone ? "Continue to quiz" : "Complete module",
    onExit: () => setView("lesson"),
    exitLabel: "Lesson",
  });

  const dialog = (
    <CompletionDialog
      open={unlocked !== null}
      moduleName={moduleTitle(mod)}
      basePath={basePath}
      unlocked={unlocked ?? []}
      journeyDone={journeyDone}
      onClose={closeDialog}
    />
  );

  return (
    <JourneyGround className="flex min-h-0 flex-1 flex-col gap-6">
      {preview && links.edit && <PreviewBanner editHref={links.edit} />}
      <header className="flex shrink-0 flex-wrap items-end justify-between gap-x-6 gap-y-3">
        <div className="flex min-w-0 items-center gap-3">
          <PageTitle className="truncate">{moduleTitle(mod)}</PageTitle>
          <StatusChip status={status} />
        </div>
      </header>

      {status === "locked" ? (
        <div className="max-w-md">
          <Lock className="size-icon-xl text-os-muted" aria-hidden />
          <h2 className="mt-3 text-lg font-semibold">This module is locked</h2>
          <p className="mt-2 text-muted-foreground">It builds on earlier modules. Finish these first:</p>
          <ul className="mt-5 divide-y divide-border">
            {prerequisites.map((p) => (
              <li key={p.id}>
                <Link to={`${basePath}/${p.id}`} className="flex items-center gap-3 py-3 text-sm transition-colors hover:text-os-accent-ink">
                  {completed.has(p.id) ? (
                    <CheckCircle2 className="size-icon text-os-green" aria-label="Completed" />
                  ) : (
                    <span className="h-4 w-4 rounded-full border-2 border-os-accent-ink" aria-label="Not completed" />
                  )}
                  {moduleTitle(p)}
                </Link>
              </li>
            ))}
          </ul>
        </div>
      ) : (
        <div className="grid min-h-0 flex-1 gap-6 lg:grid-cols-[280px_minmax(0,1fr)] lg:gap-0">
          <ModuleOutline
            module={mod}
            view={view}
            pageIndex={pageIndex}
            labDone={labDone}
            quizDone={quizDone}
            onSelectPage={setPage}
            onOpen={(v) => (v === "slides" ? setSlide(0) : setView(v))}
          />
          {view === "slides" ? (
            <ModuleSlides key={mod.id} module={mod} index={slideIndex} onIndexChange={setSlide} finalAction={afterSlides} />
          ) : view === "quiz" && mod.quiz ? (
            <QuizView
              key={mod.id}
              quiz={mod.quiz}
              alreadyPassed={quizDone}
              continueLabel={isCompleted ? "Back to journey" : hasLab(mod) && !labDone ? "Continue to lab" : "Complete module"}
              onPassed={() => undefined}
              onContinue={() => finishActivity("quiz")}
            />
          ) : (
            <LessonView
              module={mod}
              backHref={basePath}
              pageIndex={pageIndex}
              isCompleted={isCompleted}
              completing={saving}
              onPageChange={setPage}
              onOpenLab={() => setView("lab")}
              onOpenQuiz={() => setView("quiz")}
              onComplete={() => completeModule()}
            />
          )}
        </div>
      )}

      {view === "lab" && hasLab(mod) && status !== "locked" && mounted &&
        createPortal(
          <div className={`fixed inset-0 ${Z.takeover} bg-background font-os text-foreground`}>
            {mod.studio ? (
              <LearnerStudioLab
                key={mod.id}
                studio={mod.studio}
                moduleId={mod.id}
                submission={submission}
                preview={preview}
                title={moduleTitle(mod)}
                subtitle={`${journeyTitle(journey)}, lab`}
                isCompleted={labDone}
                onComplete={() => finishActivity("lab")}
                completeLabel={mod.quiz && !quizDone ? "Continue to quiz" : "Complete module"}
                onExit={() => setView("lesson")}
              />
            ) : (
              mod.lab &&
              (preview ? (
                <LabIDE key={mod.id} {...codeLab(mod.lab)} />
              ) : (
                <LearnerCodeLab key={mod.id} moduleId={mod.id} saved={labSite} {...codeLab(mod.lab)} />
              ))
            )}
          </div>,
          document.body,
        )}
      {dialog}
    </JourneyGround>
  );
}
