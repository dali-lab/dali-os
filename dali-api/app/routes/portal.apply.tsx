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
import { SubmitCheckCard } from "~/components/portal/apply/SubmitCheckCard";
import { applyPages, generalPartsWithBreaks, pageOfPart, pageOfQuestion, type ApplyPart, type ApplySegment } from "~/hiring/lib/apply-pages";
import { checkApplication, submitPlan, START_TERM_KEY, type ApplyIssue } from "~/hiring/lib/apply-check";
import { FormPageHeading, FormPagerNav, useFormPager } from "~/forms/components/FormPager";
import { PageBarPortal } from "~/components/shell/page-bar-slot";
import { SaveStatus } from "~/components/ui/SaveStatus";
import { Notice } from "~/components/ui/Notice";
import { SectionNavMobile, SectionNavDesktop, BackToTopButton } from "~/components/portal/apply/SectionNav";
import { getDomainColor, getPickedQuestions, formatShortDate, buildSections, type DomainShape, type ContinuedProgress } from "~/hiring/lib/apply-sections";
import type { WaitlistedApplicationOption } from "~/hiring/lib/continued-interest.server";
import { formatDeadline } from "~/lib/display";
import { Tooltip } from "~/components/ui/floating";
import type { SubmissionCheckResult } from "~/lib/submission-check";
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
import { Pill, StatusTag } from "~/components/ui/Pill";
import { cn } from "~/lib/cn";
import { Z } from "~/components/ui/z";

export const handle = {
  breadcrumbTrail: (data: unknown) => {
    const { cycleName } = data as { cycleName?: string | null };
    return [LISTS.portalApplications, { label: cycleName ?? "Apply" }];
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
  const [showWarningModal, setShowWarningModal] = useState(false);
  const [showReviewModal, setShowReviewModal] = useState(false);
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

  const openDomainIds = selectedDomainIds.filter(id => !closedDomainIds.has(id));
  const check = checkApplication({
    formQuestions: formQuestions as Question[],
    answers,
    generalFrozen,
    startTermMissing: startTermOptions.length > 0 && !startTermId,
    openDomainIds,
    domains: domains as DomainShape[],
    hasChallenges,
    pickedChallengeByDomain,
    domainAnswers,
    continuedFrom,
    continuedQuestions: continuedInterest?.questions ?? [],
    continuedAnswers,
  });
  const { wordCountErrors } = check;
  const plan = submitPlan(
    check,
    openDomainIds.map(id => ({
      id,
      name: (domains as DomainShape[]).find(d => d.id === id)?.name ?? "",
      submitted: isAlreadySubmitted && isSubmittedDomain(id),
    })),
  );
  const issues = [...check.shared, ...openDomainIds.flatMap(id => check.byDomain[id] ?? [])];

  const { urlChecks, checkUrlField, collectUrlQuestions, runUrlChecksForReview } = useApplyUrlChecks({
    formQuestions: formQuestions as Question[],
    answers,
    generalLocked: generalFrozen,
    domains: domains as DomainShape[],
    selectedDomainIds: plan.sendIds,
    continuedFrom,
    continuedInterest,
    continuedAnswers,
    domainAnswers,
    pickedChallengeByDomain,
  });

  async function openReview() {
    setUrlWarnings({});
    setAcceptedUrlWarnings(false);
    if (!draft || plan.blocked) return;
    setCheckingUrls(true);
    try {
      const warnings = await runUrlChecksForReview();
      if (Object.keys(warnings).length > 0) {
        setUrlWarnings(warnings);
        setShowWarningModal(true);
        return;
      }
      setShowReviewModal(true);
    } finally {
      setCheckingUrls(false);
    }
  }

  function doSubmit(force = false) {
    setUrlWarnings({});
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
    form.set("submitDomainIds", JSON.stringify(plan.sendIds));
    form.set("urlQuestions", JSON.stringify(force ? [] : urlQuestions));
    if (startTermOptions.length > 0) form.set("startTermId", startTermId ?? "");

    submitFetcher.submit(form, { method: "post" });
  }

  function goToFirstWarning() {
    const key = Object.keys(urlWarnings)[0];
    if (!key) return;
    const part = parts.find(({ questions }) => questions.some(q => q.key === key));
    goTo(pageOfQuestion(pages, part?.id ?? "", key), `question-${key}`);
  }

  useEffect(() => {
    if (submitFetcher.state === "idle" && submitFetcher.data) {
      setSubmitting(false);
      if (submitFetcher.data.error) {
        toast.error(submitFetcher.data.error);
        return;
      }
      if (submitFetcher.data.wordCountErrors) {
        toast.error("Some answers are over their word limit. Shorten them, then submit again.");
        return;
      }
      if (submitFetcher.data.urlWarnings) {
        const warnings: Record<string, string> = {};
        for (const [key, result] of Object.entries(submitFetcher.data.urlWarnings) as [string, SubmissionCheckResult][]) {
          warnings[key] = result.message;
        }
        setUrlWarnings(warnings);
        setShowWarningModal(true);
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
  const generalParts = generalPartsWithBreaks(formQuestions as Question[], answers);
  const withoutBreaks = (questions: Question[]) => questions.filter(q => q.type !== "pageBreak");
  const generalPart = (id: string, questions: Question[]): ApplyPart[] =>
    withoutBreaks(questions).length === 0 ? [] : [{ id, questions: generalFrozen ? withoutBreaks(questions) : questions }];
  const parts: ApplyPart[] = [
    ...generalPart("general-before", generalParts.before),
    ...selectedDomainIds.flatMap((domainId): ApplyPart[] => {
      const domain = (domains as DomainShape[]).find(d => d.id === domainId);
      if (!domain || (!hasChallenges && !continuedFrom[domainId])) return [];
      const questions = continuedFrom[domainId]
        ? visibleQuestions(continuedInterest?.questions ?? [], continuedAnswers[domainId] ?? {})
        : visibleQuestions(getPickedQuestions(domain, pickedChallengeByDomain[domainId]), domainAnswers[domainId] ?? {});
      return [{ id: `domain-${domainId}`, questions: closedDomainIds.has(domainId) ? withoutBreaks(questions) : questions }];
    }),
    ...generalPart("general-after", generalParts.after),
  ];
  const pages = applyPages(parts);
  const pager = useFormPager(
    pages.map(page => ({ questions: page.segments.flatMap(segment => segment.questions) })),
  );
  const page = pages[pager.index];

  const [target, setTarget] = useState<{ anchor: string; focus: boolean } | null>(null);
  function goTo(pageIndex: number, anchor: string, focus = true) {
    pager.goTo(pageIndex);
    setTarget({ anchor, focus });
  }
  function goToIssue(issue: ApplyIssue) {
    goTo(issue.key === START_TERM_KEY ? 0 : pageOfQuestion(pages, issue.partId, issue.key), `question-${issue.key}`);
  }
  useEffect(() => {
    if (!target) return;
    const el = document.getElementById(target.anchor);
    setTarget(null);
    if (!el) return;
    el.scrollIntoView({ behavior: "smooth", block: "start" });
    if (target.focus) {
      el.querySelector<HTMLElement>("input, textarea, button, [contenteditable='true']")?.focus({ preventScroll: true });
    }
  }, [target, pager.index]);
  function jumpToSection(id: string) {
    goTo(Math.max(0, pageOfPart(pages, id)), `section-${id}`, false);
  }
  const shownPage = useRef(pager.index);
  useEffect(() => {
    if (shownPage.current === pager.index) return;
    shownPage.current = pager.index;
    if (!target) document.getElementById("apply-top")?.scrollIntoView({ block: "start" });
  }, [pager.index, target]);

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
        setActiveSection(top.target.getAttribute("data-apply-part"));
      },
      { rootMargin: "-120px 0px -55% 0px", threshold: 0 },
    );
    document.querySelectorAll("[data-apply-part]").forEach(el => observer.observe(el));
    return () => observer.disconnect();
  }, [draft, sectionIdsKey, pager.index]);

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
      <div className="mt-1 text-sm text-muted-foreground">
        <p>
          Closes <span className="font-semibold text-foreground">{formatDeadline(deadline)}</span>. Your answers save as you type.
        </p>
        {showPerDomain && (
          <ul className="mt-1 space-y-0.5">
            {selected
              .filter(d => d.closeDate)
              .map(d => (
                <li key={d.id}>
                  {d.name} {d.closed ? "closed" : "closes"} {formatDeadline(d.closeDate!)}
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
      <section aria-labelledby="apply-domains" className="rounded-os-card border border-border bg-card px-5 py-5">
        <h2 id="apply-domains" className="text-base font-semibold text-foreground">
          Domains <span className="os-required-mark">*</span>
        </h2>
        <p className="mb-3 mt-1 text-sm text-muted-foreground">
          {hasChallenges ? "Each one adds its own questions. You can change this until you submit." : "Pick the ones you want to join. You can change this until you submit."}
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
                  content={`Closed ${closeLabel}.${isSelected ? " In review." : ""}`}
                >
                  <button type="button" aria-disabled="true" aria-pressed={isSelected} className={`${pillClasses} cursor-default`}>
                    {label}
                  </button>
                </Tooltip>
              );
            }
            return (
              <button key={d.id} type="button" aria-pressed={isSelected} onClick={() => toggleDomain(d.id)} className={pillClasses}>
                {label}
              </button>
            );
          })}
        </div>
      </section>
    );
  }

  function renderStartTermPicker() {
    if (startTermOptions.length === 0) return null;
    return (
      <section id={`question-${START_TERM_KEY}`} aria-labelledby="apply-start-term" className="scroll-mt-24 rounded-os-card border border-border bg-card px-5 py-5 max-md:scroll-mt-32">
        <h2 id="apply-start-term" className="text-base font-semibold text-foreground">
          Start term <span className="os-required-mark">*</span>
        </h2>
        <p className="mb-3 mt-1 text-sm text-muted-foreground">The term you would begin if you are hired.</p>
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
      </section>
    );
  }

  function renderGeneralSegment(segment: ApplySegment) {
    const after = segment.partId === "general-after";
    return (
      <section
        key={`${segment.partId}-${segment.questions[0]?.key}`}
        id={segment.first ? `section-${segment.partId}` : undefined}
        data-apply-part={segment.partId}
        className="scroll-mt-24 space-y-6 rounded-os-card border border-border bg-card px-5 py-5 max-md:scroll-mt-32"
      >
        <h2 className="text-base font-semibold text-foreground">{after ? "Anything else" : "General"}</h2>
        <FormPageHeading page={segment} />
        {!after && segment.first && !isEmptyBlocks(generalDescription) && (
          <div className="text-foreground">
            <DocEditor features="notes" density="compact" editable={false} initialContent={generalDescription} />
          </div>
        )}
        {generalFrozen ? (
          <>
            {!after && (
              <p className="text-sm text-muted-foreground">
                These answers are being reviewed and can't be changed. You can still finish any domain that is open.
              </p>
            )}
            <QuestionList questions={segment.questions} answers={answers} presigned={false} />
          </>
        ) : (
          segment.questions.map(renderGeneralField)
        )}
      </section>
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
      <div className="max-w-reading px-4 py-10 sm:px-6">
        <div className="mb-6 flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0">
            <PageTitle>{`${cycleName} application`}</PageTitle>
            {renderDeadlineLine()}
          </div>
          {waitlistedButton}
        </div>

        <div className="space-y-4">
          {renderDomainSelector()}

          {error && <p className="text-sm text-destructive">{error}</p>}

          <div>
            <Button onClick={handleCreateDraft} pending={creating} disabled={selectedDomainIds.length === 0}>
              Start application
            </Button>
          </div>
        </div>
        {waitlistedModal}
      </div>
    );
  }

  return (
    <div id="apply-top" className="scroll-mt-24 px-4 py-10 touch:pb-24 sm:px-6">
      <PageBarPortal slot="status">
        <SaveStatus
          state={autosave.status}
          title={autosave.error ?? undefined}
          onRetry={autosave.status === "error" ? () => void autosave.saveNow() : undefined}
        />
      </PageBarPortal>
      <div className={cn("sticky top-0 -mx-4 mb-2 bg-background/95 px-4 pt-1 backdrop-blur supports-[backdrop-filter]:bg-background/80 sm:-mx-6 sm:px-6 lg:hidden", Z.chrome)}>
        <SectionNavMobile sections={sections} activeSection={activeSection} onJump={jumpToSection} />
      </div>

      <div className="lg:grid lg:grid-cols-[minmax(0,720px)_220px] lg:gap-10">
        <div className="min-w-0">
          <div className="mb-6 flex flex-wrap items-start justify-between gap-3">
            <div className="min-w-0 flex-1 basis-[260px]">
              <PageTitle className="max-sm:break-words">{`${cycleName} application`}</PageTitle>
              {renderDeadlineLine()}
            </div>
            <div className="flex flex-wrap items-center gap-3">
              {isAlreadySubmitted && notSubmittedDomainNames.length > 0 ? (
                <Pill dot="unset">Not submitted: {notSubmittedDomainNames.join(", ")}</Pill>
              ) : isAlreadySubmitted ? (
                <StatusTag word="Submitted" />
              ) : (
                <StatusTag word="Draft" />
              )}
              {waitlistedButton}
            </div>
          </div>

          <div className="space-y-4">
            {autosave.status === "error" && autosave.error && (
              <Notice
                tone="danger"
                action={
                  <Button type="button" variant="secondary" size="sm" onClick={() => void autosave.saveNow()}>
                    Try again
                  </Button>
                }
              >
                {autosave.error}
              </Notice>
            )}
            {pager.isFirst && renderDomainSelector()}
            {pager.isFirst && renderStartTermPicker()}

            {page.segments.map(segment => {
              if (!segment.partId.startsWith("domain-")) return renderGeneralSegment(segment);
              const domainId = segment.partId.slice("domain-".length);
              return (
                <DomainQuestionsCard
                  key={`${segment.partId}-${segment.first ? "first" : segment.questions[0]?.key}`}
                  domainId={domainId}
                  segment={segment}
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
              );
            })}

            {pager.isLast && (
              <SubmitCheckCard
                plan={plan}
                issues={issues}
                onGoTo={goToIssue}
                onSubmit={() => void openReview()}
                pending={submitting || checkingUrls}
              >
                {Object.keys(urlWarnings).length > 0 && (
                  <Notice tone="warning">
                    Some of your links look private or broken. You can still submit, but reviewers may not be able to open them.
                  </Notice>
                )}
              </SubmitCheckCard>
            )}
            <FormPagerNav pager={pager} noun="Page" />
          </div>
        </div>

        <SectionNavDesktop sections={sections} activeSection={activeSection} onJump={jumpToSection} />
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
        leftOut={plan.leftOut}
        selectedDomainIds={selectedDomainIds.filter(id => plan.sendIds.includes(id) || closedDomainIds.has(id))}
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
          goToFirstWarning();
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
