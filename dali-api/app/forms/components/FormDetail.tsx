import { useEffect, useRef, useState, type ComponentProps } from "react";
import { Link, useFetcher, useLoaderData, useSearchParams } from "react-router";
import { ArrowRight, Copy, History, Lock, Plus, QrCode, Settings, Undo2 } from "lucide-react";
import { DocEditor } from "~/components/doc";
import { PageTitleHeader } from "~/components/doc-chrome/PageTitleHeader";
import { ItemMenu } from "~/components/drive/ItemMenu";
import { AddComponentMenu, FormBuilderTab, offeredGroups, type BuilderAction } from "~/components/form-builder/FormBuilder";
import { QuestionCard, QuestionIndent } from "~/components/form-builder/QuestionCard";
import type { PageRowControl } from "~/components/os-page";
import { ShareDialog } from "~/components/sharing/ShareDialog";
import { EditorBar } from "~/components/shell/EditorBar";
import { PageBarMenuItems, PageBarTitle } from "~/components/shell/page-bar-slot";
import { PageBarShareButton } from "~/components/shell/PageBarShareButton";
import { Button } from "~/components/ui/Button";
import { useConfirmSubmit, useDialog } from "~/components/ui/dialog";
import { EmptyState } from "~/components/ui/empty-state/EmptyState";
import { Tooltip } from "~/components/ui/floating";
import { Notice } from "~/components/ui/Notice";
import { SkeletonRows } from "~/components/ui/Skeleton";
import { useToast } from "~/components/ui/toast";
import { FormPreviewModal } from "~/forms/components/FormPreviewModal";
import { FormQrDialog } from "~/forms/components/FormQrDialog";
import { FormSettingsView } from "~/forms/components/FormSettings";
import { FormVersionMenu } from "~/forms/components/FormVersionMenu";
import { formViewOf, ResultsTabs, type FormView } from "~/forms/components/ResultsControls";
import { VersionResults } from "~/forms/components/VersionResults";
import { VersionSummary } from "~/forms/components/VersionSummary";
import { isLayoutOnly } from "~/forms/lib/form-answers";
import type { HiringFormLink } from "~/forms/lib/form-links.server";
import { questionNumbers, ruleDepths, showIfSentence } from "~/forms/lib/form-logic";
import { useDraftAutosave } from "~/forms/lib/use-draft-autosave";
import type { loader } from "~/forms/routes/forms.edit.$formId";
import { useIsMobile } from "~/hooks/useIsMobile";
import { useUserTimeZone } from "~/hooks/useUserTimeZone";
import { isEmptyBlocks } from "~/lib/blocks";
import { quoted } from "~/lib/confirm-copy";
import { formatDateShort } from "~/lib/display";
import type { Question } from "~/types";

type DraftPayload = { questions: Question[]; description: unknown };

function serializeDraft({ questions, description }: DraftPayload) {
  return JSON.stringify([questions, isEmptyBlocks(description) ? "" : description]);
}

export type FormVersion = ReturnType<
  typeof useLoaderData<typeof loader>
>["form"]["versions"][number];

// Editor page for a single form. A top bar (name, versions, settings, preview,
// share, publish) over either the builder — component library on the left,
// canvas on the right — or a selected version, shown as its questions or its
// results. Results belong to the version they were collected on.
//
// The draft autosaves as the builder changes (save-draft). It is NOT usable:
// published fills always serve the latest frozen version, never the draft.
// Publish freezes the draft into an immutable version (save-version).
export function FormDetail() {
  const { form } = useLoaderData<typeof loader>();
  return <FormEditor key={form.id} />;
}

function FormEditor() {
  const { form, terms, projects, mappedQuestions, fillers, usages, managing, hiringLinks: rawHiringLinks, collabToken, results, summary, tracker, page } = useLoaderData<typeof loader>();
  // The staffing slot binding, if any: {{term}} in this form's questions
  // resolves from it (see FormBuilderTab's termBinding).
  const staffingBinding = usages.find((u) => u.kind === "staffing") ?? null;
  const hiringLinks: HiringFormLink[] = rawHiringLinks ?? [];
  const tz = useUserTimeZone();
  // Saves can go out after the member has left, when the current URL is another page's.
  const formAction = `/forms/edit/${form.id}`;
  const saveFetcher = useFetcher<{ ok?: boolean; error?: string }>();
  const publishingEdits = saveFetcher.state !== "idle";
  const saveError =
    saveFetcher.data && "error" in saveFetcher.data ? saveFetcher.data.error : null;
  const draftFetcher = useFetcher<{ ok?: boolean; error?: string }>();
  const discardFetcher = useFetcher<{ ok?: boolean; error?: string }>();
  const openFetcher = useFetcher<{ ok?: boolean; resumed?: boolean; error?: string }>();
  const dialog = useDialog();
  const toast = useToast();
  const renameFetcher = useFetcher();
  const [shareOpen, setShareOpen] = useState(false);
  const [qrOpen, setQrOpen] = useState(false);

  // Deleting a not-yet-used version (accidental-versioning cleanup). Guarded by
  // a confirm dialog; the server re-checks the lock before deleting.
  const deleteFetcher = useFetcher<{ ok?: boolean; error?: string }>();
  const confirmSubmit = useConfirmSubmit();
  const deleteError =
    deleteFetcher.data && "error" in deleteFetcher.data
      ? deleteFetcher.data.error
      : null;

  const draftRef = useRef(form.draft);
  draftRef.current = form.draft;
  const latestVersion = form.versions.length
    ? form.versions[form.versions.length - 1]
    : null;
  const hasDraft = form.draft != null;
  const hasEmailQuestion = (latestVersion?.questions ?? []).some((q) => q.type === "email");

  const [searchParams, setSearchParams] = useSearchParams();
  const tab = formViewOf(searchParams);
  const view = tab === "summary" || tab === "responses" ? "results" : "questions";
  const settingsOpen = tab === "settings";
  const showSummary = tab !== "responses";

  const [selectedVersionId, setSelectedVersionId] = useState<string | null>(
    () =>
      (view === "results"
        ? form.versions.find(
            (v) => String(v.versionNumber) === searchParams.get("version"),
          )?.id
        : undefined) ??
      latestVersion?.id ??
      null,
  );
  // Open straight into the builder when there's a draft to resume or no
  // version exists yet; otherwise land on the latest version's preview.
  const [isEditing, setIsEditing] = useState(
    view !== "results" && (hasDraft || form.versions.length === 0),
  );

  const opening = useRef<{ version: FormVersion; actions: BuilderAction[] } | null>(null);
  const discarding = useRef(false);

  const shownResultsId = view === "results" ? ((summary ?? results)?.versionId ?? null) : null;
  useEffect(() => {
    if (!shownResultsId) return;
    opening.current = null;
    setSelectedVersionId(shownResultsId);
    setIsEditing(false);
  }, [shownResultsId]);

  function showVersion(id: string, nextView: "questions" | "results") {
    opening.current = null;
    setSelectedVersionId(id);
    setIsEditing(false);
    const version = form.versions.find((v) => v.id === id);
    if (nextView === "results" && version) {
      setSearchParams(
        { tab: "summary", version: String(version.versionNumber) },
        { replace: true, preventScrollReset: true },
      );
    } else if (searchParams.has("tab")) {
      setSearchParams({}, { replace: true, preventScrollReset: true });
    }
  }

  const selectedVersion = form.versions.find(
    (v) => v.id === selectedVersionId,
  );
  const depths = ruleDepths(selectedVersion?.questions ?? []);
  const numbers = questionNumbers(selectedVersion?.questions ?? []);

  // Seed the builder: resume the draft if present, else duplicate the version
  // the user chose to branch from, else start blank.
  const [seed, setSeed] = useState<{
    questions: Question[];
    description: unknown;
  }>(() =>
    form.draft
      ? { questions: form.draft.questions, description: form.draft.description }
      : latestVersion
        ? { questions: latestVersion.questions, description: latestVersion.description }
        : { questions: [], description: null },
  );

  // After a save-version round-trips and the loader re-runs (version count
  // grows, draft cleared), select the new version and leave edit mode.
  const prevCount = useRef(form.versions.length);
  useEffect(() => {
    if (form.versions.length > prevCount.current) {
      setSelectedVersionId(form.versions[form.versions.length - 1].id);
      setIsEditing(false);
    }
    prevCount.current = form.versions.length;
  }, [form.versions.length]);

  // If the selected version disappears (deleted in place), fall back to the
  // latest so the right pane doesn't show the empty state while versions exist.
  useEffect(() => {
    if (
      selectedVersionId &&
      !form.versions.some((v) => v.id === selectedVersionId)
    ) {
      setSelectedVersionId(latestVersion?.id ?? null);
    }
  }, [form.versions, selectedVersionId, latestVersion?.id]);

  // A monotonic key for the builder. Bumped only when we deliberately re-seed
  // (startEditing) so the builder remounts then — NOT on every loader
  // revalidation (e.g. after a draft save flips hasDraft), which would wipe the
  // user's in-progress edits and the "Saved" flash.
  const [editKey, setEditKey] = useState(0);

  // Set to open FormPreviewModal, showing what the form would look like once
  // published — either the builder's live in-progress state or a saved
  // version's frozen questions, depending on which "Preview" button was used.
  // `reference` questions only store a source key, so the modal can't render
  // their option cards until forms/preview-resolve fills them in — the button
  // stays in a loading state until that round-trip lands.
  const [previewData, setPreviewData] = useState<{
    questions: Question[];
    description: unknown;
    prefill?: Record<string, string>;
  } | null>(null);
  const previewFetcher = useFetcher<
    { ok: true; questions: Question[]; prefill?: Record<string, string> } | { error: string }
  >();
  const previewPendingDescription = useRef<unknown>(null);
  function requestPreview(payload: { questions: Question[]; description: unknown }) {
    previewPendingDescription.current = payload.description;
    const fd = new FormData();
    fd.set("questions", JSON.stringify(payload.questions));
    fd.set("formId", form.id);
    previewFetcher.submit(fd, { method: "post", action: "/forms/preview-resolve" });
  }
  useEffect(() => {
    const data = previewFetcher.data;
    if (data && "questions" in data) {
      setPreviewData({
        questions: data.questions,
        description: previewPendingDescription.current,
        prefill: data.prefill,
      });
    }
  }, [previewFetcher.data]);
  const previewResolving = previewFetcher.state !== "idle";

  function blankSeed() {
    return latestVersion
      ? { questions: latestVersion.questions, description: latestVersion.description }
      : { questions: [], description: null };
  }

  const autosave = useDraftAutosave<DraftPayload>({
    send: (payload) => {
      const fd = new FormData();
      fd.set("intent", "save-draft");
      fd.set("id", form.id);
      fd.set("questions", JSON.stringify(payload.questions));
      fd.set("description", isEmptyBlocks(payload.description) ? "" : JSON.stringify(payload.description));
      draftFetcher.submit(fd, { method: "post", action: formAction });
    },
    busy: draftFetcher.state !== "idle",
    result: draftFetcher.data,
    serialize: serializeDraft,
    baseline: seed,
  });

  useEffect(() => {
    if (!isEditing) return;
    return () => void autosave.flush();
  }, [isEditing, editKey]);

  const [startWith, setStartWith] = useState<BuilderAction[]>([]);
  const builderRun = useRef<((action: BuilderAction) => void) | null>(null);
  /** Adds, opens or removes a question, in the draft: a saved version never changes. */
  function changeQuestions(action: BuilderAction) {
    if (opening.current) opening.current.actions.push(action);
    else if (isEditing && builderRun.current) {
      if (searchParams.has("tab")) setSearchParams({}, { replace: true, preventScrollReset: true });
      builderRun.current(action);
    } else void openVersion(selectedVersion, action);
  }

  function startEditing(next: DraftPayload, actions: BuilderAction[] = []) {
    setStartWith(actions);
    if (searchParams.has("tab")) {
      setSearchParams({}, { replace: true, preventScrollReset: true });
    }
    setSeed(next);
    setEdited(null);
    autosave.reset(next);
    setEditKey((k) => k + 1);
    setIsEditing(true);
  }

  /** Opens the builder on the draft if there is one, else on `version` (the latest when left out). */
  async function openVersion(version: FormVersion | null | undefined = latestVersion, action?: BuilderAction) {
    const actions = action ? [action] : [];
    const from = version ?? latestVersion;
    if (form.draft || !from || !collabToken) {
      startEditing(form.draft ?? (from ? { questions: from.questions, description: from.description } : blankSeed()), actions);
      return;
    }
    const request = { version: from, actions };
    opening.current = request;
    const saved = await saveLastChange();
    if (opening.current !== request) return;
    if (!saved) {
      opening.current = null;
      return;
    }
    openFetcher.submit({ intent: "open-version", id: form.id, versionId: from.id }, { method: "post", action: formAction });
  }

  useEffect(() => {
    if (openFetcher.state !== "idle" || !openFetcher.data || !opening.current) return;
    const { version, actions } = opening.current;
    opening.current = null;
    if (!openFetcher.data.ok) {
      toast.error("Couldn't open that version. Try again.");
      resumeAutosave();
      return;
    }
    startEditing(
      (openFetcher.data.resumed && form.draft) || { questions: version.questions, description: version.description },
      actions,
    );
  }, [openFetcher.state, openFetcher.data]);

  function resumeAutosave() {
    if (isEditing && builderSnapshot.current) onBuilderChange(builderSnapshot.current());
  }

  async function saveLastChange() {
    if (autosave.status === "error") autosave.retry();
    const saved = await autosave.flush();
    if (!saved) toast.error("Couldn't save your last change.");
    return saved;
  }

  async function publishEdits() {
    if (isEditing) await autosave.flush();
    else if (!(await saveLastChange())) return;
    const snapshot = isEditing ? builderSnapshot.current?.() : draftRef.current;
    if (!snapshot) return;
    const fd = new FormData();
    fd.set("id", form.id);
    fd.set("intent", "save-version");
    fd.set("publish", "true");
    fd.set("questions", JSON.stringify(snapshot.questions));
    fd.set("description", isEmptyBlocks(snapshot.description) ? "" : JSON.stringify(snapshot.description));
    saveFetcher.submit(fd, { method: "post", action: formAction });
  }

  async function discardDraft() {
    const confirmed = await dialog.confirm({
      title: `Discard changes to ${quoted(form.name, "this form")}?`,
      description: latestVersion ? "Your unpublished changes are deleted. The last version stays as it is." : "The questions you added are deleted.",
      confirmLabel: "Discard",
      tone: "destructive",
    });
    if (!confirmed) return;
    await autosave.flush();
    discarding.current = true;
    autosave.reset(blankSeed());
    discardFetcher.submit({ intent: "discard-draft", id: form.id }, { method: "post", action: formAction });
  }

  useEffect(() => {
    if (discardFetcher.state !== "idle" || !discardFetcher.data) return;
    discarding.current = false;
    if (!discardFetcher.data.ok) {
      resumeAutosave();
      return;
    }
    autosave.reset(blankSeed());
    if (form.versions.length > 0) {
      setIsEditing(false);
    } else {
      const next = blankSeed();
      setSeed(next);
      setEditKey((k) => k + 1);
    }
  }, [discardFetcher.state, discardFetcher.data]);

  const builderSnapshot = useRef<
    (() => { questions: Question[]; description: unknown }) | null
  >(null);

  const [edited, setEdited] = useState<{ count: number; changed: boolean } | null>(null);
  const onBuilderChange = (payload: DraftPayload) => {
    if (discarding.current || opening.current) return;
    setEdited({ count: payload.questions.length, changed: serializeDraft(payload) !== serializeDraft(blankSeed()) });
    autosave.schedule(payload);
  };
  const live = managing ? form.versions.length > 0 : form.published;
  const unpublished = hasDraft || (isEditing && !!edited?.changed);
  const draftCount = isEditing ? (edited?.count ?? seed.questions.length) : (form.draft?.questions.length ?? 0);

  const canPreview = !previewResolving && (isEditing || !!selectedVersion);
  function preview() {
    if (isEditing && builderSnapshot.current) {
      requestPreview(builderSnapshot.current());
    } else if (selectedVersion) {
      requestPreview({
        questions: selectedVersion.questions,
        description: selectedVersion.description,
      });
    }
  }

  const nextVersionNumber = (latestVersion?.versionNumber ?? 0) + 1;
  const versionLine = isEditing
    ? latestVersion
      ? `Draft of version ${nextVersionNumber}`
      : "First draft"
    : selectedVersion
      ? `Version ${selectedVersion.versionNumber}, ${live ? "published" : "saved"} by ${selectedVersion.createdByName} on ${formatDateShort(selectedVersion.createdAt, tz)}`
      : "No versions yet";

  const formView: FormView = isEditing && view === "results" ? "questions" : tab;

  const fillUrl =
    form.published && form.publicToken
      ? `${typeof window !== "undefined" ? window.location.origin : ""}/forms/fill/${form.publicToken}`
      : null;
  const publishToggle = usePublishToggle({ formId: form.id, action: formAction, name: form.name, published: form.published, inUse: usages.length > 0 });

  async function copyFillLink() {
    if (!fillUrl) return;
    try {
      await navigator.clipboard.writeText(fillUrl);
      toast.success("Link copied.");
    } catch {
      toast.error("Couldn't copy the link.");
    }
  }

  const [icon, setIcon] = useState(form.iconEmoji ?? null);
  const rename = (name: string) => renameFetcher.submit({ intent: "rename-form", id: form.id, name }, { method: "post", action: formAction });
  useEffect(() => setIcon(form.iconEmoji ?? null), [form.iconEmoji]);
  const iconFetcher = useFetcher();

  const publish: ComponentProps<typeof EditorBar>["publish"] = unpublished || isEditing
    ? {
        label: live ? "Publish changes" : "Publish",
        pending: publishingEdits || publishToggle.busy,
        onClick: () => void publishEdits(),
        disabledReason: draftCount === 0 ? "Add a question first" : !unpublished && live && "There are no changes to publish",
      }
    : live
      ? { label: "Publish changes", onClick: () => {}, disabledReason: "There are no changes to publish" }
      : form.versions.length > 0 && { label: "Publish", pending: publishToggle.busy, onClick: () => void publishToggle.toggle() };

  const phone = useIsMobile();
  const versionLineRef = useRef<HTMLDivElement>(null);
  const addQuestion: PageRowControl = {
    kind: "menu",
    key: "add-question",
    label: "Add question",
    icon: Plus,
    items: offeredGroups(true).flatMap((g) =>
      g.items.map((c) => ({ key: c.type, label: c.label, icon: c.icon, onSelect: () => changeQuestions({ add: c.type }) })),
    ),
  };

  return (
    <div className="space-y-6">
      <PageBarTitle title={form.name} onRename={rename} emoji={icon} />
      <PageTitleHeader
        title={form.name}
        iconEmoji={icon}
        canEdit
        onRename={rename}
        onIconChange={(next) => {
          setIcon(next);
          iconFetcher.submit({ intent: "set-form-icon", id: form.id, iconEmoji: next ?? "" }, { method: "post", action: formAction });
        }}
      />
      <EditorBar
        status={live ? "Live" : "Draft"}
        hasChanges={live && unpublished}
        save={isEditing && autosave.status !== "idle" ? autosave.status : undefined}
        onRetrySave={autosave.retry}
        preview={(isEditing || !!selectedVersion) && { onClick: () => canPreview && preview(), pending: previewResolving }}
        publish={publish}
      >
        {!managing && <PageBarShareButton onClick={() => setShareOpen(true)} />}
      </EditorBar>
      <div ref={versionLineRef} className="-mt-3 md:-mt-5 flex flex-wrap items-center gap-x-4 gap-y-1 text-sm text-muted-foreground">
        <FormVersionMenu
          formId={form.id}
          versions={form.versions}
          live={live}
          draftQuestionCount={hasDraft ? (form.draft?.questions.length ?? 0) : null}
          currentLabel={versionLine}
          selectedVersionId={isEditing ? null : (selectedVersionId ?? null)}
          editingDraft={isEditing}
          tz={tz}
          onOpenDraft={() => void openVersion()}
          onNewVersion={() => void openVersion()}
          onSelect={(v) => showVersion(v.id, "questions")}
          onResults={(v) => showVersion(v.id, "results")}
          onEdit={(v) => void openVersion(v)}
          deleteFetcher={deleteFetcher}
          confirmSubmit={confirmSubmit}
        />
        {managing && (
          <Tooltip content="That feature decides who can fill in the form and when, so you share it there.">
            {managing.href ? (
              <Link to={managing.href} className="inline-flex items-center gap-1.5 hover:text-foreground">
                <Lock className="size-icon-sm" aria-hidden />
                Managed by {managing.label}
              </Link>
            ) : (
              <span tabIndex={0} className="inline-flex items-center gap-1.5">
                <Lock className="size-icon-sm" aria-hidden />
                Managed by {managing.label}
              </span>
            )}
          </Tooltip>
        )}
      </div>
      <PageBarMenuItems
        items={[
          form.published && !managing && form.publicToken && { group: "overflow", key: "view-live", label: "View live", icon: ArrowRight, to: `/forms/fill/${form.publicToken}` },
          fillUrl && !managing && { group: "contents", key: "copy-form-link", label: "Copy form link", icon: Copy, onSelect: () => void copyFillLink() },
          fillUrl && !managing && { group: "contents", key: "qr", label: "QR code", icon: QrCode, onSelect: () => setQrOpen(true) },
          form.versions.length > 0 && { group: "contents", key: "history", label: "Version history", icon: History, onSelect: () => versionLineRef.current?.querySelector("button")?.click() },
          { group: "contents", key: "settings", label: "Settings", icon: Settings, onSelect: () => setSearchParams({ tab: "settings" }) },
          hasDraft && { group: "end", key: "discard-draft", label: "Discard changes", icon: Undo2, safety: "asks", onSelect: () => void discardDraft() },
          form.published && !managing && { group: "end", key: "unpublish", label: "Unpublish", icon: Lock, safety: "asks", onSelect: () => void publishToggle.toggle() },
        ]}
      />
      <ItemMenu
        item={{ id: form.id, title: form.name, type: "form", workspaceType: page.workspaceType ?? "Lab", workspaceId: page.workspaceId }}
        noun="form"
        canManage
        askFirst={form.published ? "Its link stops working. You can restore the form from Trash." : null}
      />
      {!managing && (
        <ShareDialog
          page={{ id: form.id, title: form.name, workspaceType: page.workspaceType ?? "Lab" }}
          open={shareOpen}
          onClose={() => setShareOpen(false)}
          fillUrl={fillUrl}
        />
      )}
      {fillUrl && (
        <FormQrDialog open={qrOpen} onClose={() => setQrOpen(false)} fillUrl={fillUrl} formName={form.name} />
      )}

      {(deleteError || saveError || publishToggle.error) && (
        <Notice tone="danger">{deleteError ?? saveError ?? publishToggle.error}</Notice>
      )}

      <ResultsTabs
        controls={formView === "questions" && !phone ? [addQuestion] : []}
        view={formView}
        version={selectedVersion && !isEditing ? { number: selectedVersion.versionNumber, responseCount: selectedVersion.submissionCount } : null}
      />

      {settingsOpen && (
        <FormSettingsView
          managing={managing}
          usages={usages}
          hiringLinks={hiringLinks}
          rankedChoices={{
            questions: form.versions[form.versions.length - 1]?.questions ?? [],
            blocks: form.rankedChoiceBlocks,
          }}
          formId={form.id}
          oneResponsePerMember={form.oneResponsePerMember}
          allowResponseEdit={form.allowResponseEdit}
          remindBeforeClose={form.remindBeforeClose}
          confirmationMessage={form.confirmationMessage}
          sendReceipt={form.sendReceipt}
          audience={form.audience}
          hasEmailQuestion={hasEmailQuestion}
          notifyOnSubmission={form.notifyOnSubmission}
          listed={form.listed}
          opensAt={form.opensAt}
          closesAt={form.closesAt}
        />
      )}

      {/* Hidden, not unmounted, so edits to the draft survive a look at settings. */}
      <div hidden={settingsOpen}>
        {isEditing ? (
          <FormBuilderTab
            // Tells the question editor what {{term}} resolves to here, and
            // warns when the form drives no slot so the token can't resolve.
            termBinding={staffingBinding}
            // Remount only on a deliberate re-seed (startEditing bumps
            // editKey), so a draft save's revalidation doesn't blow away
            // in-progress edits. FormBuilderTab reads its initial* props
            // only on mount.
            key={editKey}
            formId={form.id}
            collabToken={collabToken ?? null}
            initialQuestions={seed.questions}
            initialDescription={seed.description}
            terms={terms}
            projects={projects}
            mappedQuestions={mappedQuestions}
            fillers={fillers}
            allowCheckbox
            onChange={onBuilderChange}
            snapshotRef={builderSnapshot}
            runRef={builderRun}
            startWith={startWith}
          />
        ) : selectedVersion ? (
          <div className="space-y-4">
            {view === "results" && showSummary ? (
              summary && summary.versionId === selectedVersion.id ? (
                <VersionSummary
                  key={selectedVersion.id}
                  formId={form.id}
                  versionNumber={selectedVersion.versionNumber}
                  data={summary}
                  tracker={tracker}
                  totalCount={selectedVersion.submissionCount}
                />
              ) : (
                <SkeletonRows rows={6} label="Loading responses" />
              )
            ) : view === "results" ? (
              results && results.versionId === selectedVersion.id ? (
                <VersionResults
                  key={selectedVersion.id}
                  formId={form.id}
                  versionNumber={selectedVersion.versionNumber}
                  results={results}
                  tracker={tracker}
                />
              ) : (
                <SkeletonRows rows={6} label="Loading responses" />
              )
            ) : (
              <div className="max-w-reading space-y-3">
                {!isEmptyBlocks(selectedVersion.description) && (
                  <div className="rounded-os-card border border-border bg-card p-4">
                    {/* Keyed per version: DocEditor reads initialContent once,
                        so switching versions must remount it. */}
                    <DocEditor
                      key={selectedVersion.id}
                      features="notes"
                      density="compact"
                      editable={false}
                      initialContent={selectedVersion.description}
                    />
                  </div>
                )}
                {selectedVersion.questions.map((q) => (
                  <QuestionIndent key={q.key} depth={depths.get(q.key) ?? 0}>
                    <QuestionCard
                      question={q}
                      number={isLayoutOnly(q.type) ? undefined : numbers.get(q.key)}
                      showIf={q.data.showIf ? showIfSentence(q.data.showIf, numbers, selectedVersion.questions) : null}
                      onEdit={() => changeQuestions({ edit: q.key })}
                      onRemove={() => changeQuestions({ remove: q.key })}
                    />
                  </QuestionIndent>
                ))}
                {phone && <AddComponentMenu allowCheckbox onAdd={(type) => changeQuestions({ add: type })} />}
              </div>
            )}
          </div>
        ) : (
          <EmptyState art="answer-card" title="No questions yet" actions={<Button onClick={() => void openVersion()}>Build the form</Button>}>
            Questions you add show up here.
          </EmptyState>
        )}
      </div>

      {previewData && (
        <FormPreviewModal
          formId={form.id}
          formName={form.name}
          iconEmoji={form.iconEmoji}
          description={previewData.description}
          confirmationMessage={form.confirmationMessage}
          questions={previewData.questions}
          prefill={previewData.prefill}
          onClose={() => setPreviewData(null)}
        />
      )}
    </div>
  );
}

function usePublishToggle({ formId, action, name, published, inUse }: { formId: string; action: string; name: string; published: boolean; inUse: boolean }) {
  const fetcher = useFetcher<{ error?: string }>();
  const dialog = useDialog();

  async function toggle() {
    if (
      published &&
      !(await dialog.confirm({
        title: `Unpublish ${quoted(name, "this form")}?`,
        description: `Its link stops working${inUse ? ", and it's hidden where it's in use," : ""} until you publish it again.`,
        confirmLabel: "Unpublish",
      }))
    ) {
      return;
    }
    fetcher.submit({ intent: published ? "unpublish-form" : "publish-form", id: formId }, { method: "post", action });
  }

  return { toggle, busy: fetcher.state !== "idle", error: fetcher.data?.error ?? null };
}
