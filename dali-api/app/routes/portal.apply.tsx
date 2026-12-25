import { LISTS } from "~/lib/page-trails";
import { useState, useRef, useEffect } from "react";
import { useLoaderData, useFetcher } from "react-router";
import type { Route } from "./+types/portal.apply";
import { loadPortalApply } from "~/hiring/lib/portal-apply.server";
import { runPortalApplyAction } from "~/hiring/lib/portal-apply-actions.server";
import { ApplyReviewModal } from "~/components/portal/apply/ApplyReviewModal";
import { UrlWarningModal } from "~/components/portal/apply/UrlWarningModal";
import { WaitlistedModal } from "~/components/portal/apply/WaitlistedModal";
import { DomainQuestionsCard } from "~/components/portal/apply/DomainQuestionsCard";
import { useApplyUrlChecks } from "~/components/portal/apply/use-apply-url-checks";
import { CycleChooser } from "~/components/portal/apply/CycleChooser";
import { PageTitle } from "~/components/PageTitle";
import { ReopenApplication } from "~/components/portal/apply/ReopenApplication";
import { useApplyAutosave } from "~/components/portal/apply/use-apply-autosave";
import { domainRemoval } from "~/components/portal/apply/domain-removal";
import { SectionNavMobile, SectionNavDesktop, BackToTopButton } from "~/components/portal/apply/SectionNav";
import { getDomainColor, formatShortDate, computeRequiredProgress, buildSections, visibleGeneralParts, type DomainShape, type ContinuedProgress } from "~/hiring/lib/apply-sections";
import type { WaitlistedApplicationOption } from "~/hiring/lib/continued-interest.server";
import { formatDeadline } from "~/hiring/components/ApplicationTracker";
import { APPLICATION_TZ } from "~/lib/timezone";
import { Tooltip } from "~/components/ui/floating";
import type { SubmissionCheckResult } from "~/lib/submission-check";
import type { WordCountViolation } from "~/lib/word-count";
import { countRequired, visibleQuestions } from "~/forms/lib/form-logic";
import { termCodeLabel } from "~/lib/display";
import type { Question } from "~/types";
import { ApplicantErrorBoundary } from "~/components/ApplicantErrorBoundary";
import { QuestionList } from "~/hiring/components/ApplicationAnswers";
import { DocEditor } from "~/components/doc";
import { isEmptyBlocks } from "~/lib/blocks";
import { FormField } from "~/forms/components/FormField";
import { useToast } from "~/components/ui/toast";
import { useDialog } from "~/components/ui/dialog";
import { Button } from "~/components/ui/Button";
import { ToggleChip } from "~/components/ui/ToggleChip";
import { Pill } from "~/components/ui/Pill";
import { Check } from "lucide-react";
import { Spinner } from "~/components/ui/Spinner";
import { useOsChrome } from "~/components/os-chrome";
import { cn } from "~/lib/cn";
import { Z } from "~/components/ui/z";

export const handle = {
  breadcrumbTrail: (data: unknown) => {
    const { cycleName } = data as { cycleName?: string | null };
    return [LISTS.portalApplications, { label: cycleName ? `${cycleName} application` : "Apply" }];
  },
};

export const meta: Route.MetaFunction = () => [{ title: "Apply · DALI OS" }];

export async function loader({ request, params }: Route.LoaderArgs) {
  return loadPortalApply(request, params.cycleId);
}

export async function action({ request }: Route.ActionArgs) {
  return runPortalApplyAction(request);
}

export default function PortalApply() {
  const loaderData = useLoaderData<typeof loader>();
  if (loaderData.kind === "choose") return <CycleChooser cycles={loaderData.choose} requested={loaderData.requested} />;
  if (loaderData.isWithdrawn && loaderData.draft) {
    return <ReopenApplication cycleName={loaderData.cycleName} applicationId={loaderData.draft.id} />;
  }
  return <ApplyForm key={loaderData.formKey} loaderData={loaderData} />;
}

type ApplyLoaderData = Extract<ReturnType<typeof useLoaderData<typeof loader>>, { kind: "apply" }>;

function ApplyForm({ loaderData }: { loaderData: ApplyLoaderData }) {
  const toast = useToast();
  const chrome = useOsChrome();
  const { cycleId, cycleName, formQuestions, generalDescription, domains, isAlreadySubmitted, hasChallenges } = loaderData;
  const startTermOptions: { id: string; code: string }[] = loaderData.startTermOptions ?? [];
  const continuedInterest: { description: any; questions: Question[] } | null =
    loaderData.continuedInterest;
  const waitlistedApplications: WaitlistedApplicationOption[] = loaderData.waitlistedApplications;
  const continuedFrom: Record<string, string> = loaderData.continuedFrom;
  const generalFrozen: boolean = !!loaderData.generalFrozen;
  const closedSelectedDomainIds: string[] = loaderData.closedSelectedDomainIds ?? [];
  const closedDomainIds = new Set((domains as DomainShape[]).filter(d => d.closed).map(d => d.id));
  const deadline: string | null = loaderData.deadline ?? null;
  const cycleCloseDate: string | null = loaderData.closeDate ?? null;
  const [continuedAnswers, setContinuedAnswers] = useState<Record<string, Record<string, string>>>(
    loaderData.continuedInterestAnswers,
  );
  const [showWaitlistedModal, setShowWaitlistedModal] = useState(false);
  const reuseFetcher = useFetcher<{ error?: string }>();
  const dialog = useDialog();
  const [draft, setDraft] = useState(loaderData.draft);
  const [selectedDomainIds, setSelectedDomainIds] = useState<string[]>(
    loaderData.draft?.selectedDomainIds ?? [],
  );
  const [answers, setAnswers] = useState<Record<string, string>>(
    (loaderData.draft?.answers as Record<string, string>) ?? {},
  );
  const [domainAnswers, setDomainAnswers] = useState<Record<string, Record<string, string>>>(
    () => {
      const initial: Record<string, Record<string, string>> = {};
      for (const da of loaderData.draft?.domainApplications ?? []) {
        initial[da.domainId] = (da.answers as Record<string, string>) ?? {};
      }
      return initial;
    },
  );
  const [pickedChallengeByDomain, setPickedChallengeByDomain] = useState<Record<string, string>>(
    () => {
      const initial: Record<string, string> = {};
      for (const da of loaderData.draft?.domainApplications ?? []) {
        if (da.domainId && da.challengeVersionId) initial[da.domainId] = da.challengeVersionId;
      }
      return initial;
    },
  );
  const [startTermId, setStartTermId] = useState<string | null>(
    loaderData.draft?.startTermId ?? null,
  );
  const [hasSavedOnce] = useState(() => {
    const initialAnswers = (loaderData.draft?.answers as Record<string, string> | undefined) ?? {};
    if (Object.values(initialAnswers).some(v => typeof v === "string" && v.trim() !== "")) return true;
    for (const da of loaderData.draft?.domainApplications ?? []) {
      const daAnswers = (da.answers as Record<string, string> | undefined) ?? {};
      if (Object.values(daAnswers).some(v => typeof v === "string" && v.trim() !== "")) return true;
    }
    return false;
  });
  const [submitting, setSubmitting] = useState(false);
  const [checkingUrls, setCheckingUrls] = useState(false);
  const [acceptedUrlWarnings, setAcceptedUrlWarnings] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [urlWarnings, setUrlWarnings] = useState<Record<string, string>>({});
  const [wordCountErrors, setWordCountErrors] = useState<Record<string, WordCountViolation>>({});
  const [showWarningModal, setShowWarningModal] = useState(false);
  const [showReviewModal, setShowReviewModal] = useState(false);
  const warningBannerRef = useRef<HTMLDivElement | null>(null);
  const createFetcher = useFetcher();
  const submitFetcher = useFetcher();
  const selectionBeforeUpdate = useRef<{ ids: string[]; picks: Record<string, string> } | null>(null);

  const autosave = useApplyAutosave({
    url: "/portal/apply",
    initiallySaved: hasSavedOnce,
    buildBody: () =>
      draft
        ? new URLSearchParams({
            intent: "save-draft",
            applicationId: draft.id,
            answers: JSON.stringify(answers),
            domainAnswers: JSON.stringify(buildDomainAnswersPayload()),
            ...(startTermOptions.length > 0 && { startTermId: startTermId ?? "" }),
          })
        : null,
  });
  const scheduleSave = autosave.schedule;

  function setAnswer(key: string, value: string) {
    setAnswers(prev => ({ ...prev, [key]: value }));
    scheduleSave();
  }

  function setDomainAnswer(domainId: string, key: string, value: string) {
    setDomainAnswers(prev => ({
      ...prev,
      [domainId]: { ...(prev[domainId] ?? {}), [key]: value },
    }));
    scheduleSave();
  }

  function setContinuedAnswer(domainId: string, key: string, value: string) {
    setContinuedAnswers(prev => ({
      ...prev,
      [domainId]: { ...(prev[domainId] ?? {}), [key]: value },
    }));
    scheduleSave();
  }

  function buildDomainAnswersPayload() {
    return (draft?.domainApplications ?? [])
      .filter((da: any) => selectedDomainIds.includes(da.domainId))
      .map((da: any) => ({
        domainApplicationId: da.id,
        answers: domainAnswers[da.domainId] ?? {},
        ...(continuedFrom[da.domainId] && {
          continuedInterestAnswers: continuedAnswers[da.domainId] ?? {},
        }),
      }));
  }

  async function reuseWaitlisted(option: WaitlistedApplicationOption) {
    await autosave.saveNow();
    reuseFetcher.submit(
      {
        intent: "use-waitlisted",
        cycleId,
        waitlistedDomainApplicationId: option.domainApplicationId,
      },
      { method: "post" },
    );
  }

  async function stopReusing(domainId: string, domainName: string) {
    if (
      !(await dialog.confirm({
        title: `Start a new ${domainName} application?`,
        description:
          "Your waitlisted application stays on file, but your continued interest answers are cleared and you answer this cycle's questions instead.",
        confirmLabel: "Start",
        tone: "destructive",
      }))
    )
      return;
    await autosave.saveNow();
    reuseFetcher.submit(
      { intent: "stop-using-waitlisted", applicationId: draft?.id ?? "", domainId },
      { method: "post" },
    );
  }

  useEffect(() => {
    if (reuseFetcher.state === "idle" && reuseFetcher.data?.error) {
      toast.error(reuseFetcher.data.error);
    }
  }, [reuseFetcher.state, reuseFetcher.data]);

  function buildSelectedDomainsPayload(
    ids: string[],
    picks: Record<string, string>,
  ): { domainId: string; challengeVersionId: string }[] {
    const payload: { domainId: string; challengeVersionId: string }[] = [];
    for (const id of ids) {
      const cvId = picks[id];
      if (cvId || !hasChallenges) payload.push({ domainId: id, challengeVersionId: cvId ?? "" });
    }
    return payload;
  }

  function isSubmittedDomain(domainId: string): boolean {
    return (draft?.domainApplications ?? []).some((da: any) => da.domainId === domainId && !!da.submittedAt);
  }

  async function toggleDomain(domainId: string) {
    if (closedDomainIds.has(domainId)) return;
    const isAdding = !selectedDomainIds.includes(domainId);
    const newIds = isAdding
      ? [...selectedDomainIds, domainId]
      : selectedDomainIds.filter(id => id !== domainId);
    const removal = isAdding
      ? "allowed"
      : domainRemoval({ hasDraft: !!draft, remainingCount: newIds.length, submitted: isSubmittedDomain(domainId) });
    if (removal === "blocked") return;
    if (removal === "confirm") {
      const name = (domains as DomainShape[]).find(d => d.id === domainId)?.name ?? "this domain";
      const ok = await dialog.confirm({
        title: `Remove ${name} from your application?`,
        description: `Your ${name} application is under review. Removing it takes it out of review right away.`,
        confirmLabel: "Remove",
        tone: "destructive",
      });
      if (!ok) return;
    }

    let nextPicks = pickedChallengeByDomain;
    if (isAdding && !pickedChallengeByDomain[domainId]) {
      const domain = (domains as DomainShape[]).find((d: DomainShape) => d.id === domainId);
      const defaultCvId = domain?.challenges[0]?.challengeVersionId;
      if (defaultCvId) {
        nextPicks = { ...pickedChallengeByDomain, [domainId]: defaultCvId };
        setPickedChallengeByDomain(nextPicks);
      }
    }

    setSelectedDomainIds(newIds);

    if (draft) {
      selectionBeforeUpdate.current = { ids: selectedDomainIds, picks: pickedChallengeByDomain };
      const form = new FormData();
      form.set("intent", "update-domains");
      form.set("applicationId", draft.id);
      form.set("cycleId", cycleId);
      form.set("selectedDomains", JSON.stringify(buildSelectedDomainsPayload(newIds, nextPicks)));
      createFetcher.submit(form, { method: "post" });
    }
  }

  async function handleChallengePick(domainId: string, newCvId: string) {
    const currentCvId = pickedChallengeByDomain[domainId];
    if (currentCvId === newCvId) return;
    const hasAnswers = Object.values(domainAnswers[domainId] ?? {}).some(
      v => typeof v === "string" && v.trim() !== "",
    );
    if (currentCvId && hasAnswers) {
      const ok = await dialog.confirm({
        title: "Switch challenge?",
        description:
          "Switching to a different challenge clears the answers you've written for this domain, since each challenge has its own questions. This can't be undone.",
        confirmLabel: "Switch",
        tone: "destructive",
      });
      if (ok) applyChallengePick(domainId, newCvId);
      return;
    }
    applyChallengePick(domainId, newCvId);
  }

  function applyChallengePick(domainId: string, newCvId: string) {
    const nextPicks = { ...pickedChallengeByDomain, [domainId]: newCvId };
    setPickedChallengeByDomain(nextPicks);
    setDomainAnswers(prev => ({ ...prev, [domainId]: {} }));
    if (draft) {
      selectionBeforeUpdate.current = { ids: selectedDomainIds, picks: pickedChallengeByDomain };
      const form = new FormData();
      form.set("intent", "update-domains");
      form.set("applicationId", draft.id);
      form.set("cycleId", cycleId);
      form.set(
        "selectedDomains",
        JSON.stringify(buildSelectedDomainsPayload(selectedDomainIds, nextPicks)),
      );
      createFetcher.submit(form, { method: "post" });
    }
  }

  function handleCreateDraft() {
    if (selectedDomainIds.length === 0) {
      setError("Select at least one domain.");
      return;
    }
    const missing = hasChallenges && selectedDomainIds.find(id => !pickedChallengeByDomain[id]);
    if (missing) {
      setError("Pick a challenge for every selected domain.");
      return;
    }

    const form = new FormData();
    form.set("intent", "create-draft");
    form.set("cycleId", cycleId);
    form.set(
      "selectedDomains",
      JSON.stringify(buildSelectedDomainsPayload(selectedDomainIds, pickedChallengeByDomain)),
    );
    createFetcher.submit(form, { method: "post" });
  }

  useEffect(() => {
    if (createFetcher.state !== "idle" || !createFetcher.data) return;
    if (createFetcher.data.error) {
      toast.error(createFetcher.data.error);
      const before = selectionBeforeUpdate.current;
      if (before) {
        setSelectedDomainIds(before.ids);
        setPickedChallengeByDomain(before.picks);
      }
      selectionBeforeUpdate.current = null;
      return;
    }
    selectionBeforeUpdate.current = null;
    if (createFetcher.data.draft) {
      const newDraft = createFetcher.data.draft;
      setDraft(newDraft);
      setDomainAnswers(prev => {
        const updated = { ...prev };
        for (const da of newDraft.domainApplications ?? []) {
          if (!updated[da.domainId] || Object.keys(updated[da.domainId]).length === 0) {
            updated[da.domainId] = (da.answers as Record<string, string>) ?? {};
          }
        }
        return updated;
      });
      setPickedChallengeByDomain(prev => {
        const updated = { ...prev };
        for (const da of newDraft.domainApplications ?? []) {
          if (da.domainId && da.challengeVersionId) {
            updated[da.domainId] = da.challengeVersionId;
          }
        }
        return updated;
      });
    }
  }, [createFetcher.state, createFetcher.data]);

  const continuedProgress: ContinuedProgress = Object.fromEntries(
    Object.keys(continuedFrom).map(domainId => {
      const counted = countRequired(
        visibleQuestions(continuedInterest?.questions ?? [], continuedAnswers[domainId] ?? {}),
        continuedAnswers[domainId],
      );
      return [domainId, { required: counted.required, answered: counted.answered }];
    }),
  );

  function validateForReview(): string | null {
    if (!draft) return null;
    if (selectedDomainIds.length === 0) {
      return "Select at least one domain.";
    }
    const missingPick = hasChallenges && selectedDomainIds.find(id => !pickedChallengeByDomain[id]);
    if (missingPick) {
      return "Pick a challenge for every selected domain.";
    }
    if (startTermOptions.length > 0 && !startTermId) {
      return "Choose the term you'd start in.";
    }
    const { totalRequired, totalAnswered } = computeRequiredProgress(
      formQuestions as Question[],
      domains as DomainShape[],
      selectedDomainIds,
      pickedChallengeByDomain,
      answers,
      domainAnswers,
      continuedProgress,
      closedDomainIds,
      generalFrozen,
    );
    const totalMissing = totalRequired - totalAnswered;
    if (totalMissing > 0) {
      return `Answer all required questions (${totalMissing} of ${totalRequired} unanswered).`;
    }
    return null;
  }

  const { urlChecks, checkUrlField, collectUrlQuestions, runUrlChecksForReview } = useApplyUrlChecks({
    formQuestions: formQuestions as Question[],
    answers,
    generalLocked: generalFrozen,
    domains: domains as DomainShape[],
    selectedDomainIds,
    continuedFrom,
    continuedInterest,
    continuedAnswers,
    domainAnswers,
    pickedChallengeByDomain,
  });

  async function openReviewIfValid() {
    setError(null);
    setUrlWarnings({});
    setWordCountErrors({});
    setAcceptedUrlWarnings(false);
    if (!draft) return;
    const validationError = validateForReview();
    if (validationError) {
      setError(validationError);
      return;
    }
    setCheckingUrls(true);
    try {
      const warnings = await runUrlChecksForReview();
      if (Object.keys(warnings).length > 0) {
        setUrlWarnings(warnings);
        setShowWarningModal(true);
        setTimeout(() => warningBannerRef.current?.scrollIntoView({ behavior: "smooth", block: "nearest" }), 50);
        return;
      }
      setShowReviewModal(true);
    } finally {
      setCheckingUrls(false);
    }
  }

  function doSubmit(force = false) {
    setError(null);
    setUrlWarnings({});
    setWordCountErrors({});
    if (!draft) return;

    const urlQuestions = collectUrlQuestions();

    setSubmitting(true);

    const daPayload = buildDomainAnswersPayload();

    const form = new FormData();
    form.set("intent", "submit");
    form.set("applicationId", draft.id);
    form.set("answers", JSON.stringify(answers));
    form.set("domainAnswers", JSON.stringify(daPayload));
    form.set("selectedDomainIds", JSON.stringify(selectedDomainIds));
    form.set("urlQuestions", JSON.stringify(force ? [] : urlQuestions));
    if (startTermOptions.length > 0) form.set("startTermId", startTermId ?? "");

    submitFetcher.submit(form, { method: "post" });
  }

  function scrollToFirstWarning() {
    const firstKey = Object.keys(urlWarnings)[0];
    if (!firstKey) return;
    const el = document.getElementById(`question-${firstKey}`);
    if (el) {
      setTimeout(() => el.scrollIntoView({ behavior: "smooth", block: "center" }), 50);
    }
  }

  useEffect(() => {
    if (submitFetcher.state === "idle" && submitFetcher.data) {
      setSubmitting(false);
      if (submitFetcher.data.error) {
        toast.error(submitFetcher.data.error);
        return;
      }
      if (submitFetcher.data.wordCountErrors) {
        setWordCountErrors(submitFetcher.data.wordCountErrors);
        setTimeout(() => warningBannerRef.current?.scrollIntoView({ behavior: "smooth", block: "nearest" }), 50);
        return;
      }
      if (submitFetcher.data.urlWarnings) {
        const warnings: Record<string, string> = {};
        for (const [key, result] of Object.entries(submitFetcher.data.urlWarnings) as [string, SubmissionCheckResult][]) {
          warnings[key] = result.message;
        }
        setUrlWarnings(warnings);
        setShowWarningModal(true);
        setTimeout(() => warningBannerRef.current?.scrollIntoView({ behavior: "smooth", block: "nearest" }), 50);
      }
    } else if (submitFetcher.state === "idle") {
      setSubmitting(false);
    }
  }, [submitFetcher.state, submitFetcher.data]);

  const sections = buildSections(
    formQuestions as Question[],
    domains as DomainShape[],
    selectedDomainIds,
    pickedChallengeByDomain,
    answers,
    domainAnswers,
    continuedProgress,
    closedDomainIds,
    generalFrozen,
  );
  const { totalRequired, totalAnswered } = computeRequiredProgress(
    formQuestions as Question[],
    domains as DomainShape[],
    selectedDomainIds,
    pickedChallengeByDomain,
    answers,
    domainAnswers,
    continuedProgress,
    closedDomainIds,
    generalFrozen,
  );
  const [activeSection, setActiveSection] = useState<string | null>(null);
  const sectionIdsKey = sections.map(s => s.id).join(",");

  useEffect(() => {
    if (!draft || sections.length === 0) return;
    const observer = new IntersectionObserver(
      entries => {
        const visible = entries.filter(e => e.isIntersecting);
        if (visible.length === 0) return;
        const top = visible.reduce((a, b) =>
          a.boundingClientRect.top < b.boundingClientRect.top ? a : b,
        );
        const id = top.target.id.replace(/^section-/, "");
        setActiveSection(id);
      },
      { rootMargin: "-120px 0px -55% 0px", threshold: 0 },
    );
    for (const s of sections) {
      const el = document.getElementById(`section-${s.id}`);
      if (el) observer.observe(el);
    }
    return () => observer.disconnect();
  }, [draft, sectionIdsKey]);

  const notSubmittedDomainNames: string[] = (draft?.domainApplications ?? [])
    .filter((da: any) => selectedDomainIds.includes(da.domainId) && !closedDomainIds.has(da.domainId) && !da.submittedAt)
    .map((da: any) => (domains as DomainShape[]).find(d => d.id === da.domainId)?.name)
    .filter((name: string | undefined): name is string => !!name);

  function renderDeadlineLine() {
    if (!deadline) return null;
    const selected = (domains as DomainShape[]).filter(d => selectedDomainIds.includes(d.id));
    const distinctCloseDates = new Set(selected.map(d => d.closeDate).filter(Boolean));
    const showPerDomain = selected.length > 0 && distinctCloseDates.size > 1;
    return (
      <div className="text-sm text-muted-foreground mb-6">
        <p>
          Your deadline:{" "}
          <span className="font-medium text-foreground">{formatDeadline(deadline, APPLICATION_TZ)}</span>
        </p>
        {showPerDomain && (
          <ul className="mt-1 space-y-0.5">
            {selected
              .filter(d => d.closeDate)
              .map(d => (
                <li key={d.id}>
                  {d.name} {d.closed ? "closed" : "closes"} {formatDeadline(d.closeDate!, APPLICATION_TZ)}
                </li>
              ))}
          </ul>
        )}
      </div>
    );
  }

  function renderGeneralField(q: Question) {
    return (
      <FormField
        key={q.key}
        id={`question-${q.key}`}
        question={q}
        labelClassName="font-semibold"
        value={answers[q.key] ?? ""}
        onChange={v => setAnswer(q.key, v)}
        urlCheckState={urlChecks[q.key]}
        onUrlBlur={() => checkUrlField(q.key, answers[q.key] ?? "", q.type as "github_url" | "figma_url" | "drive_url")}
        belowField={
          <>
            {urlWarnings[q.key] && (
              <p className="text-xs text-os-amber mt-1">{urlWarnings[q.key]}</p>
            )}
            {wordCountErrors[q.key] && (
              <p className="text-xs text-destructive mt-1">
                Over the {wordCountErrors[q.key].maxWords}-word limit ({wordCountErrors[q.key].wordCount} words).
              </p>
            )}
          </>
        }
      />
    );
  }

  const lastSelectedLocked = !!draft && selectedDomainIds.length === 1;

  function renderDomainSelector() {
    return (
      <div className="px-6 py-5 rounded-os-card bg-card border border-border">
        <h3 className="text-base font-bold text-foreground mb-1">
          Domains <span className="os-required-mark">*</span>
        </h3>
        <p className="text-xs text-muted-foreground mb-3">
          Select the domains you'd like to apply for. You can change this anytime before submitting.
        </p>
        <div className="flex flex-wrap gap-2">
          {(domains as DomainShape[]).map((d, i) => {
            const isSelected = selectedDomainIds.includes(d.id);
            const color = getDomainColor(i);
            const isClosed = !!d.closed;
            const closeLabel = d.closeDate ? formatShortDate(d.closeDate) : null;
            const showSecondaryDate = !!closeLabel && d.closeDate !== cycleCloseDate;
            const pillClasses = `px-3 py-1.5 rounded-full text-sm font-medium border transition-colors ${
              isSelected
                ? `${color.bg} ${color.pillText} border-transparent`
                : isClosed
                  ? "bg-muted text-muted-foreground border-border cursor-not-allowed opacity-70"
                  : "bg-card text-foreground border-border hover:border-os-accent-ink"
            }`;
            const label = (
              <span className="flex items-center gap-1.5">
                {d.name}
                {showSecondaryDate && (
                  <span className={isSelected ? "text-xs opacity-80" : "text-xs text-muted-foreground"}>
                    · closes {closeLabel}
                  </span>
                )}
              </span>
            );
            if (isSelected && lastSelectedLocked) {
              return (
                <Tooltip key={d.id} content="Add another domain before removing this one.">
                  <button type="button" aria-disabled="true" className={`${pillClasses} cursor-default`}>
                    {label}
                  </button>
                </Tooltip>
              );
            }
            if (isClosed) {
              return (
                <Tooltip
                  key={d.id}
                  content={`Closed ${closeLabel}.${isSelected ? " Under review." : ""}`}
                >
                  <button type="button" disabled className={pillClasses}>
                    {label}
                  </button>
                </Tooltip>
              );
            }
            return (
              <button key={d.id} type="button" onClick={() => toggleDomain(d.id)} className={pillClasses}>
                {label}
              </button>
            );
          })}
        </div>
      </div>
    );
  }

  function renderStartTermPicker() {
    if (startTermOptions.length === 0) return null;
    return (
      <div className="px-6 py-5 rounded-os-card bg-card border border-border">
        <h3 className="text-base font-bold text-foreground mb-1">
          Start term <span className="os-required-mark">*</span>
        </h3>
        <p className="text-xs text-muted-foreground mb-3">
          Which term would you begin in if you're hired? You can change this anytime before submitting.
        </p>
        <div className="flex flex-wrap gap-2">
          {startTermOptions.map(t => {
            const isSelected = startTermId === t.id;
            return (
              <ToggleChip
                key={t.id}
                on={isSelected}
                onToggle={() => {
                  setStartTermId(t.id);
                  void autosave.saveNow(body => body.set("startTermId", t.id));
                }}
              >
                {termCodeLabel(t.code)}
              </ToggleChip>
            );
          })}
        </div>
      </div>
    );
  }

  const reusing = reuseFetcher.state !== "idle";
  const creating = createFetcher.state !== "idle";
  const waitlistedButton = waitlistedApplications.length > 0 && (
    <Button type="button" variant="secondary" onClick={() => setShowWaitlistedModal(true)} disabled={reusing}>
      Use waitlisted application
    </Button>
  );
  const waitlistedModal = (
    <WaitlistedModal
      open={showWaitlistedModal}
      onClose={() => setShowWaitlistedModal(false)}
      reusing={reusing}
      options={waitlistedApplications}
      continuedFrom={continuedFrom}
      onReuse={reuseWaitlisted}
    />
  );

  if (!draft) {
    return (
      <div className="px-6 py-10">
        <div className="flex items-center justify-between gap-3 mb-2">
          <h2 className={chrome.pageTitle}>{cycleName} application</h2>
          {waitlistedButton}
        </div>
        {renderDeadlineLine()}
        <p className="text-sm text-muted-foreground mb-8">
          Select the domains you'd like to apply for, then start your application.
        </p>

        <div className="space-y-8">
          {renderDomainSelector()}

          {error && <p className="text-sm text-destructive">{error}</p>}

          <div>
            <Button onClick={handleCreateDraft} pending={creating} disabled={selectedDomainIds.length === 0}>
              {creating && <Spinner label="Starting your application" size="sm" className="text-current" />}
              Start application
            </Button>
          </div>
        </div>
        {waitlistedModal}
      </div>
    );
  }

  return (
    <div className="px-6 py-10 touch:pb-24">
      <PageTitle hidden>{`${cycleName} application`}</PageTitle>
      <div className={cn("lg:hidden sticky top-0 -mx-6 px-6 pt-1 bg-background/95 backdrop-blur supports-[backdrop-filter]:bg-background/80 mb-2", Z.chrome)}>
        <SectionNavMobile sections={sections} activeSection={activeSection} />
      </div>

      <div className="lg:grid lg:grid-cols-[minmax(0,1fr)_220px] lg:gap-10">
        <div className="min-w-0">
          <div className="flex flex-col items-start gap-3 mb-2 sm:flex-row sm:items-center sm:justify-between">
            <h2 className={cn(chrome.pageTitle, "max-sm:break-words max-sm:max-w-full")}>{cycleName} application</h2>
            <div className="flex shrink-0 flex-wrap items-center gap-3 sm:flex-nowrap">
              {submitting ? (
                <Pill>Submitting...</Pill>
              ) : Object.keys(wordCountErrors).length > 0 ? (
                <Pill dot="stopped">Action required</Pill>
              ) : Object.keys(urlWarnings).length > 0 ? (
                <Pill dot="waiting">Action required</Pill>
              ) : isAlreadySubmitted && notSubmittedDomainNames.length > 0 ? (
                <Pill dot="waiting">Not submitted: {notSubmittedDomainNames.join(", ")}</Pill>
              ) : isAlreadySubmitted ? (
                <Pill dot="done">Submitted</Pill>
              ) : (
                <Pill dot="unset">Draft</Pill>
              )}
              {waitlistedButton}
            </div>
          </div>
          {renderDeadlineLine()}
          <p className="text-sm text-muted-foreground mb-8">
            Fill out the form below. Your progress is saved automatically.
          </p>

          <div className="space-y-8">
            {renderDomainSelector()}

            {renderStartTermPicker()}

        {(() => {
          const { before: beforeQuestions } = visibleGeneralParts(formQuestions as Question[], answers);
          return beforeQuestions.length > 0 ? (
            <div id="section-general-before" className="rounded-os-card bg-card px-6 py-5 space-y-6 scroll-mt-24 max-md:scroll-mt-32 border border-border">
              <h3 className="text-sm font-bold text-foreground uppercase tracking-wider">General questions</h3>
              {!isEmptyBlocks(generalDescription) && (
                <div className="text-foreground">
                  <DocEditor
                    features="notes"
                    density="compact"
                    editable={false}
                    initialContent={generalDescription}
                  />
                </div>
              )}
              {generalFrozen && (
                <p className="text-xs text-muted-foreground">
                  Your general application is under review and can't be changed. You can still finish
                  any domain that is open.
                </p>
              )}
              {generalFrozen && (
                <QuestionList questions={beforeQuestions} answers={answers} presigned={false} />
              )}
              {(generalFrozen ? [] : beforeQuestions).map(renderGeneralField)}
            </div>
          ) : null;
        })()}

        {selectedDomainIds.map(domainId => (
          <DomainQuestionsCard
            key={domainId}
            domainId={domainId}
            domains={domains as DomainShape[]}
            hasChallenges={hasChallenges}
            continuedFrom={continuedFrom}
            continuedInterest={continuedInterest}
            continuedAnswers={continuedAnswers}
            domainAnswers={domainAnswers}
            pickedChallengeByDomain={pickedChallengeByDomain}
            closedDomainIds={closedDomainIds}
            urlChecks={urlChecks}
            urlWarnings={urlWarnings}
            wordCountErrors={wordCountErrors}
            reusing={reusing}
            stopReusing={stopReusing}
            toggleDomain={toggleDomain}
            canRemove={!lastSelectedLocked}
            handleChallengePick={handleChallengePick}
            setDomainAnswer={setDomainAnswer}
            setContinuedAnswer={setContinuedAnswer}
            checkUrlField={checkUrlField}
          />
        ))}

        {(() => {
          const { after: afterQuestions } = visibleGeneralParts(formQuestions as Question[], answers);
          return afterQuestions.length > 0 ? (
            <div id="section-general-after" className="rounded-os-card bg-card px-6 py-5 space-y-6 scroll-mt-24 max-md:scroll-mt-32 border border-border">
              <h3 className="text-sm font-bold text-foreground uppercase tracking-wider">Anything else</h3>
              {generalFrozen && (
                <QuestionList questions={afterQuestions} answers={answers} presigned={false} />
              )}
              {(generalFrozen ? [] : afterQuestions).map(renderGeneralField)}
            </div>
          ) : null;
        })()}

        {error && <p className="text-sm text-destructive">{error}</p>}

        {Object.keys(wordCountErrors).length > 0 && (
          <div ref={warningBannerRef} className="rounded-os-item border border-destructive/35 bg-destructive/10 px-5 py-4">
            <p className="text-sm font-semibold text-destructive mb-1">Some answers exceed the word limit</p>
            <p className="text-xs text-destructive">
              The following answers are over the allowed word count. Trim them down before submitting.
            </p>
            <ul className="text-xs text-destructive mt-2 list-disc list-inside space-y-0.5">
              {Object.entries(wordCountErrors).map(([key, v]) => (
                <li key={key}>
                  <span className="font-semibold">{v.label}:</span> {v.wordCount} / {v.maxWords} words
                </li>
              ))}
            </ul>
          </div>
        )}

        {Object.keys(urlWarnings).length > 0 && (
          <div ref={Object.keys(wordCountErrors).length > 0 ? undefined : warningBannerRef} className="rounded-os-item border border-os-amber/35 bg-os-amber/15 px-5 py-4">
            <p className="text-sm font-semibold text-os-amber mb-1">Some URLs may have issues</p>
            <p className="text-xs text-os-amber">
              One or more of your submitted links appear to be private or inaccessible. You can still submit, but reviewers may not be able to view them.
            </p>
          </div>
        )}

        <div className="flex items-center gap-3 pt-2">
          <Button onClick={() => openReviewIfValid()} pending={submitting || checkingUrls}>
            {isAlreadySubmitted
              ? notSubmittedDomainNames.length > 0
                ? "Submit changes"
                : "Review updates"
              : "Review application"}
          </Button>
          <span role="status" className="text-xs text-muted-foreground flex items-center gap-1.5">
            {autosave.status === "saving" ? (
              <>
                <Spinner label="Saving" size="sm" />
                Saving...
              </>
            ) : autosave.status === "error" ? (
              <>
                <span className="text-destructive">{autosave.error}</span>
                <Button type="button" variant="ghost" size="sm" onClick={() => void autosave.saveNow()}>
                  Try again
                </Button>
              </>
            ) : autosave.status === "saved" ? (
              <>
                <Check className="size-icon-sm text-os-green" aria-hidden />
                Draft saved
              </>
            ) : (
              <>Changes save automatically</>
            )}
          </span>
        </div>
      </div>
        </div>

        <SectionNavDesktop sections={sections} activeSection={activeSection} />
      </div>

      <BackToTopButton />

      <ApplyReviewModal
        open={showReviewModal}
        onClose={() => setShowReviewModal(false)}
        onConfirm={() => {
          setShowReviewModal(false);
          doSubmit(acceptedUrlWarnings);
        }}
        submitting={submitting}
        isAlreadySubmitted={isAlreadySubmitted}
        startTermOptions={startTermOptions}
        startTermId={startTermId}
        selectedDomainIds={selectedDomainIds}
        domains={domains as DomainShape[]}
        closedDomainIds={closedDomainIds}
        formQuestions={formQuestions as Question[]}
        answers={answers}
        domainAnswers={domainAnswers}
        pickedChallengeByDomain={pickedChallengeByDomain}
        continuedFrom={continuedFrom}
        continuedInterest={continuedInterest}
        continuedAnswers={continuedAnswers}
      />

      <UrlWarningModal
        open={showWarningModal}
        onFix={() => {
          setShowWarningModal(false);
          scrollToFirstWarning();
        }}
        onSubmitAnyway={() => {
          setAcceptedUrlWarnings(true);
          setShowWarningModal(false);
          setShowReviewModal(true);
        }}
        submitting={submitting}
        urlWarnings={urlWarnings}
        formQuestions={formQuestions as Question[]}
        domains={domains as DomainShape[]}
      />

      {waitlistedModal}
    </div>
  );
}

export function ErrorBoundary({ error }: Route.ErrorBoundaryProps) {
  return <ApplicantErrorBoundary error={error} />;
}
