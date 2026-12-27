import { SkeletonText } from "~/components/ui/Skeleton";
// Partner application record modal — follows TaskModal's conventions (useDialog
// guarded close) but wide, with the
// detail pages' tab row over the content and the editable properties in a
// persistent sidebar on the right. specs/partner-crm.md §5.
//
// Mounted from the board route (app/partners/components/PartnerBoard.tsx),
// so every save posts through a plain fetch() to the detail route's action
// (see partner-detail-fetch.ts) rather than a <Form>/useFetcher — a
// cross-route redirect from a fetcher would navigate the whole app there.

import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { Link } from "react-router";
import {
  FolderKanban,
  Link as LinkIcon,
  Maximize2,
  MoreHorizontal,
  PenLine,
  X,
} from "lucide-react";
import { Modal, ModalClose } from "~/components/Modal";
import { Menu, MultiSelect, Select } from "~/components/ui/floating";
import { Button, buttonClasses } from "~/components/ui/Button";
import { PageTabRow } from "~/components/os-page";
import { useDialog } from "~/components/ui/dialog";
import { modalCardClass } from "~/components/os-chrome";
import { cn } from "~/lib/cn";
import { Pill } from "~/components/ui/Pill";
import { PARTNER_STAGE_LABELS } from "../lib/partner-application";
import { postPartnerApplicationIntent } from "../lib/partner-detail-fetch";
import type { PartnerCardModel } from "../lib/partner-board";
import type { ApplicationDetailResponse } from "../lib/partner-application-detail";
import { ActivityTab } from "./application/ActivityTab";
import { DetailsTab } from "./application/DetailsTab";
import { MeetingsTab } from "./application/MeetingsTab";
import { EvaluationTab } from "./application/EvaluationTab";
import { EmailTab } from "./application/EmailTab";
import { PropertyRail } from "./application/PropertyRail";
import { STAGE_TONE } from "../lib/partner-home";
import { StageActions } from "./application/StageActions";
import { useDeleteApplicationRow } from "./application/useDeleteApplicationRow";
import { APPLICATION_TABS, type RecordTab } from "../lib/record-tab";
import { PageMenuRows } from "~/components/shell/OverflowMenu";
import type { PageMenuItems } from "~/components/shell/page-menu";
import { IconButton, IconLink } from "~/components/ui/IconButton";
import { useToast } from "~/components/ui/toast";
import { copyText } from "~/lib/clipboard";
import { SowTab } from "./application/SowTab";
import { ScheduleInterviewModal } from "./ScheduleInterviewModal";
import { ProjectIcon } from "~/components/ProjectIcon";
import { ProjectIconPicker } from "~/projects/components/ProjectIconPicker";
import { TextArea } from "~/components/ui/TextArea";
import { TextInput } from "~/components/ui/TextInput";

const TAB_ROW_LIMIT = 8;

type Tab = "planning" | RecordTab;
const PLANNING_TAB = { key: "planning" as const, label: "Planning" };

const CREATE_SOURCES: { value: string; label: string }[] = [
  { value: "Manual", label: "Manual" },
  { value: "Email", label: "Email" },
  { value: "Referral", label: "Referral" },
  { value: "Form", label: "Form" },
];

export function PartnerApplicationModal({
  card,
  canEdit,
  domainOptions,
  termOptions,
  onClose,
  onChanged,
  planningTab,
  projectId,
}: {
  /** null = create mode. */
  card: Pick<PartnerCardModel, "id"> | null;
  canEdit: boolean;
  domainOptions: { id: string; name: string }[];
  termOptions: { id: string; code: string }[];
  onClose: () => void;
  /** Called after any save/move/create the caller should refresh the board for. */
  onChanged: () => void;
  planningTab?: ReactNode;
  projectId?: string | null;
}) {
  const isCreate = !card;
  const dialog = useDialog();
  const toast = useToast();
  const [tab, setTab] = useState<Tab>(planningTab ? "planning" : "overview");
  const tabs = planningTab ? [PLANNING_TAB, ...APPLICATION_TABS] : APPLICATION_TABS;
  const [detail, setDetail] = useState<ApplicationDetailResponse | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [editingTitle, setEditingTitle] = useState(false);
  const [titleDraft, setTitleDraft] = useState("");
  const [showScheduler, setShowScheduler] = useState(false);

  const loads = useRef(0);
  const load = useCallback(async () => {
    if (!card) return;
    const mine = ++loads.current;
    setLoadError(null);
    try {
      const res = await fetch(`/api/partner-applications/${card.id}`, { credentials: "include" });
      if (!res.ok) throw new Error(`Request failed: ${res.status}`);
      const next = (await res.json()) as ApplicationDetailResponse;
      if (mine === loads.current) setDetail(next);
    } catch (e) {
      if (mine === loads.current) setLoadError(e instanceof Error ? e.message : "Couldn't load this application.");
    }
  }, [card]);

  useEffect(() => {
    setDetail(null);
    void load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [card?.id]);

  const refresh = useCallback(() => {
    void load();
    onChanged();
  }, [load, onChanged]);

  // ─── Create mode ──────────────────────────────────────────────────────
  const [newTitle, setNewTitle] = useState("");
  const [contactName, setContactName] = useState("");
  const [contactEmail, setContactEmail] = useState("");
  const [newSummary, setNewSummary] = useState("");
  const [newSource, setNewSource] = useState("Manual");
  const [newTermIds, setNewTermIds] = useState<string[]>([]);
  const [newDomainIds, setNewDomainIds] = useState<string[]>([]);
  const [creating, setCreating] = useState(false);
  const [createError, setCreateError] = useState<string | null>(null);

  function createIsDirty(): boolean {
    return (
      newTitle.trim() !== "" ||
      contactName.trim() !== "" ||
      contactEmail.trim() !== "" ||
      newSummary.trim() !== "" ||
      newSource !== "Manual" ||
      newTermIds.length > 0 ||
      newDomainIds.length > 0
    );
  }

  async function submitCreate() {
    if (!newTitle.trim() || !contactEmail.trim()) return;
    setCreating(true);
    setCreateError(null);
    try {
      const res = await fetch("/api/partner-applications", {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          title: newTitle.trim(),
          applicantName: contactName.trim() || null,
          applicantEmail: contactEmail.trim(),
          summary: newSummary.trim() || null,
          source: newSource,
          targetTermIds: newTermIds,
          domainIds: newDomainIds,
        }),
      });
      if (!res.ok) {
        const body = (await res.json().catch(() => ({}))) as { error?: string };
        throw new Error(body.error ?? `Request failed: ${res.status}`);
      }
      // Stays on the board (specs/partner-crm.md §5 create mode): close the
      // modal and let the board revalidate so the new card appears at the
      // top of New, instead of navigating to the full page.
      onClose();
      onChanged();
    } catch (e) {
      setCreateError(e instanceof Error ? e.message : "Couldn't create the application.");
    } finally {
      setCreating(false);
    }
  }

  async function guardedClose() {
    if (isCreate && createIsDirty()) {
      const ok = await dialog.confirm({
        title: "Discard this application?",
        confirmLabel: "Discard",
        tone: "destructive",
      });
      if (!ok) return;
    }
    onClose();
  }

  async function saveTitle() {
    if (!detail) return;
    const trimmed = titleDraft.trim();
    setEditingTitle(false);
    if (!trimmed || trimmed === detail.application.title) return;
    const result = await postPartnerApplicationIntent(detail.application.id, "title", { title: trimmed });
    if (!result.ok) toast.error(result.error ?? "Couldn't rename this application.");
    refresh();
  }

  async function saveIcon(emoji: string | null) {
    if (!detail) return;
    const result = await postPartnerApplicationIntent(detail.application.id, "icon", { iconEmoji: emoji });
    if (!result.ok) toast.error(result.error ?? "Couldn't change the icon.");
    refresh();
  }

  const deleteRow = useDeleteApplicationRow({
    application: detail?.application,
    canEdit,
    onDeleted: () => {
      onClose();
      onChanged();
    },
  });
  const project = projectId ?? detail?.application.resultingProjectId;
  const menuItems: PageMenuItems = detail
    ? [
        project && { group: "overflow", key: "project", label: "Open project", icon: FolderKanban, to: `/projects/${project}` },
        {
          group: "link",
          key: "copy-link",
          label: "Copy link",
          icon: LinkIcon,
          onSelect: () => void copyLink(detail.application.id),
        },
        canEdit && {
          group: "place",
          key: "rename",
          label: "Rename",
          icon: PenLine,
          // After the menu has closed and handed focus back.
          onSelect: () =>
            window.setTimeout(() => {
              setTitleDraft(detail.application.title);
              setEditingTitle(true);
            }, 0),
        },
        deleteRow,
      ]
    : [];

  async function copyLink(id: string) {
    if (await copyText(`${window.location.origin}/core/partners/applications/${id}`)) toast.success("Link copied");
    else toast.error("Couldn't copy the link.");
  }

  const availableDomains = detail
    ? domainOptions.filter((d) => !detail.application.domains.some((ad) => ad.domainId === d.id))
    : domainOptions;

  return (
    <>
      <Modal
        open
        onClose={() => void guardedClose()}
        isDirty={isCreate ? false : undefined}
        labelledBy="partner-application-modal-title"
        containerClassName={cn(
          // Record mode is wider: content column plus the property sidebar.
          modalCardClass(isCreate ? "wide" : "full"),
          // A fixed frame, so switching to a short tab doesn't resize the dialog.
          isCreate ? "flex flex-col" : "flex h-[85vh] flex-col",
        )}
      >
        <div className="flex flex-shrink-0 items-start justify-between gap-3 px-6 pt-6 pb-0">
          <div className="flex min-w-0 flex-1 flex-col gap-2">
            {isCreate ? (
              <h2 id="partner-application-modal-title" className="os-modal-title min-w-0 flex-1">
                New partner application
              </h2>
            ) : editingTitle ? (
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  void saveTitle();
                }}
                className="flex min-w-0 items-center gap-2"
              >
                <TextInput
                  size="lg"
                  autoFocus
                  type="text"
                  value={titleDraft}
                  onChange={(e) => setTitleDraft(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === "Escape") {
                      e.stopPropagation();
                      setEditingTitle(false);
                    }
                  }}
                  aria-label="Application title"
                  className="min-w-0 flex-1 text-lg"
                />
                <Button type="button" variant="ghost" onClick={() => setEditingTitle(false)}>
                  Cancel
                </Button>
                <Button type="submit" variant="primary" disabled={!titleDraft.trim()}>
                  Save
                </Button>
              </form>
            ) : (
              <div className="flex min-w-0 items-center gap-2">
                {detail && canEdit && (
                  <ProjectIconPicker
                    iconEmoji={detail.application.iconEmoji}
                    editing
                    onChange={(emoji) => void saveIcon(emoji)}
                  />
                )}
                {detail && !canEdit && detail.application.iconEmoji && (
                  <ProjectIcon iconEmoji={detail.application.iconEmoji} size="lg" />
                )}
                <h2 id="partner-application-modal-title" className="os-modal-title min-w-0 flex-1 break-words">
                  {detail?.application.title ?? "Application"}
                </h2>
              </div>
            )}
            {!isCreate && detail && (
              <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-muted-foreground">
                <Pill dot={STAGE_TONE[detail.application.stage]}>
                  {PARTNER_STAGE_LABELS[detail.application.stage]}
                </Pill>
                <span className="min-w-0 truncate">
                  {detail.application.applicant.name}
                  {detail.application.partner && ` · ${detail.application.partner.name}`}
                </span>
              </div>
            )}
          </div>
          <div className="flex flex-shrink-0 items-center gap-1.5">
            {!isCreate && detail && (
              <>
                <IconLink
                  label="Open full page"
                  icon={Maximize2}
                  size="md"
                  to={`/core/partners/applications/${detail.application.id}`}
                />
              </>
            )}
            {!isCreate && detail && (
              <Menu
                align="right"
                ariaLabel={`Actions for ${detail.application.title}`}
                trigger={<IconButton label={`Actions for ${detail.application.title}`} icon={MoreHorizontal} />}
              >
                <PageMenuRows items={menuItems} />
              </Menu>
            )}
            {isCreate ? (
              <IconButton label="Close" icon={X} size="md" onClick={() => void guardedClose()} />
            ) : (
              <ModalClose onClose={onClose} />
            )}
          </div>
        </div>

        <div className="min-h-0 flex-1 overflow-y-auto px-6 pb-6 pt-4">
          {isCreate ? (
            <div className="flex flex-col gap-4">
              <label className="os-field-group">
                <span className="os-field-label">
                  Title<span className="os-required-mark">*</span>
                </span>
                <TextInput
                  autoFocus
                  value={newTitle}
                  onChange={(e) => setNewTitle(e.target.value)}
                  placeholder="What is the partner pitching?"
                />
              </label>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <label className="os-field-group">
                  <span className="os-field-label">
                    Contact email<span className="os-required-mark">*</span>
                  </span>
                  <TextInput
                    type="email"
                    value={contactEmail}
                    onChange={(e) => setContactEmail(e.target.value)}
                    placeholder="contact@company.com"
                  />
                </label>
                <label className="os-field-group">
                  <span className="os-field-label">Contact name</span>
                  <TextInput
                    value={contactName}
                    onChange={(e) => setContactName(e.target.value)}
                    placeholder="Jane Smith (optional)"
                  />
                </label>
              </div>
              <label className="os-field-group">
                <span className="os-field-label">Summary</span>
                <TextArea
                  value={newSummary}
                  onChange={(e) => setNewSummary(e.target.value)}
                  rows={3}
                  placeholder="One-paragraph synopsis for the lab."
                />
              </label>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <label className="os-field-group">
                  <span className="os-field-label">Source</span>
                  <Select
                    value={newSource}
                    onChange={setNewSource}
                    options={CREATE_SOURCES}
                    buttonClassName="w-full"
                  />
                </label>
                <label className="os-field-group">
                  <span className="os-field-label">Target terms</span>
                  <MultiSelect
                    values={newTermIds}
                    onChange={setNewTermIds}
                    options={termOptions.map((t) => ({ value: t.id, label: t.code }))}
                    ariaLabel="Target terms"
                    placeholder="None"
                    buttonClassName="w-full"
                  />
                </label>
              </div>
              <label className="os-field-group">
                <span className="os-field-label">Domains</span>
                <MultiSelect
                  values={newDomainIds}
                  onChange={setNewDomainIds}
                  options={domainOptions.map((d) => ({ value: d.id, label: d.name }))}
                  ariaLabel="Domains"
                  placeholder="None"
                  buttonClassName="w-full"
                />
              </label>
              {createError && <p className="text-sm text-destructive">{createError}</p>}
            </div>
          ) : loadError ? (
            <p className="text-sm text-destructive">{loadError}</p>
          ) : !detail ? (
            <SkeletonText lines={6} label="Loading application" />
          ) : (
            <>
            <PageTabRow
              size="sm"
              label="Application sections"
              tabs={tabs.map((t) => ({
                label: t.label,
                active: tab === t.key,
                onClick: () => setTab(t.key),
              }))}
            />
            <div className="mt-5 min-w-0 md:grid md:grid-cols-[minmax(0,1fr)_280px] md:gap-8">
              <div className="min-w-0">
                <div>
                  {tab === "planning" && planningTab}
                  {tab === "overview" && (
                    <ActivityTab
                      applicationId={detail.application.id}
                      activities={detail.activities}
                      actorNames={detail.actorNames}
                      emailThreads={detail.emailThreads}
                      canEdit={canEdit}
                      limit={TAB_ROW_LIMIT}
                      viewAllHref={`/core/partners/applications/${detail.application.id}?tab=overview`}
                      onChanged={refresh}
                    />
                  )}
                  {tab === "details" && (
                    <div className="os-form flex flex-col divide-y divide-border">
                      <DetailsTab
                        applicationId={detail.application.id}
                        summary={detail.application.summary}
                        formAnswers={detail.formAnswers}
                        domains={detail.application.domains}
                        canEdit={canEdit}
                        onChanged={refresh}
                        viewAllHref={`/core/partners/applications/${detail.application.id}?tab=details`}
                      />
                      <PropertyRail
                        sections="deal"
                        application={detail.application}
                        canEdit={canEdit}
                        domainOptions={availableDomains}
                        termOptions={termOptions}
                        contract={detail.contract}
                        contractDocuments={detail.contractDocuments}
                        onChanged={refresh}
                      />
                    </div>
                  )}
                  {tab === "sow" && (
                    <SowTab
                      applicationId={detail.application.id}
                      sowState={detail.application.sowState}
                      canEdit={canEdit}
                      collabToken={detail.collabToken}
                      userName={detail.userName}
                      onChanged={refresh}
                    />
                  )}
                  {tab === "meetings" && (
                    <MeetingsTab
                      applicationId={detail.application.id}
                      meetings={detail.application.meetings}
                      meetingRequests={detail.application.meetingRequests}
                      coreMembers={detail.coreMembers}
                      canEdit={canEdit}
                      limit={TAB_ROW_LIMIT}
                      viewAllHref={`/core/partners/applications/${detail.application.id}?tab=meetings`}
                      onScheduleMeeting={() => setShowScheduler(true)}
                      onChanged={refresh}
                    />
                  )}
                  {tab === "evaluation" && (
                    <EvaluationTab
                      applicationId={detail.application.id}
                      evalRubric={detail.application.evalRubric}
                      interviewRating={detail.application.interviewRating}
                      canEdit={canEdit}
                      onChanged={refresh}
                    />
                  )}
                  {tab === "email" && (
                    <EmailTab
                      contactId={detail.application.applicant.id}
                      threads={detail.emailThreads}
                    />
                  )}
                </div>
              </div>
              <aside
                aria-label="Application properties"
                className="os-form mt-8 flex min-w-0 flex-col divide-y divide-border border-t border-border pt-4 md:mt-0 md:border-l md:border-t-0 md:pl-6 md:pt-0"
              >
                <PropertyRail
                  sections="status"
                  application={detail.application}
                  canEdit={canEdit}
                  domainOptions={availableDomains}
                  termOptions={termOptions}
                  contract={detail.contract}
                  contractDocuments={detail.contractDocuments}
                  coreMembers={detail.coreMembers}
                  onChanged={refresh}
                />
              </aside>
            </div>
            </>
          )}
        </div>

        <div className="flex flex-shrink-0 items-center gap-2 px-5 py-4 sm:px-6">
          <div className="ml-auto flex items-center gap-3">
            {isCreate ? (
              <div className="flex gap-2">
                <button type="button" onClick={() => void guardedClose()} className={buttonClasses("ghost")}>
                  Cancel
                </button>
                <Button pending={creating}
                  variant="primary"
                  onClick={() => void submitCreate()}
                  disabled={!newTitle.trim() || !contactEmail.trim() || creating}
                >
                  Create
                </Button>
              </div>
            ) : (
              detail &&
              canEdit && (
                <StageActions
                  application={detail.application}
                  canEdit={canEdit}
                  onOpenSchedule={() => setShowScheduler(true)}
                  onChanged={refresh}
                />
              )
            )}
          </div>
        </div>
      </Modal>

      {showScheduler && detail && (
        <ScheduleInterviewModal
          applicationId={detail.application.id}
          partnerName={detail.application.applicant.name}
          partnerEmail={detail.application.applicant.email}
          onClose={() => setShowScheduler(false)}
          onScheduled={() => {
            setShowScheduler(false);
            refresh();
          }}
        />
      )}
    </>
  );
}
