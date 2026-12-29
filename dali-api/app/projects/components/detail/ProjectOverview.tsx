import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { Form, Link, useActionData, useNavigation } from "react-router";
import { AtSign, Building2, CalendarDays, Github, GraduationCap, Pencil, UserRound, Users } from "lucide-react";
import { EMPTY_VALUE } from "~/components/ui/EmptyValue";
import { SectionHeading } from "~/components/SectionHeading";
import { formatDateShort } from "~/lib/display";
import { personOption } from "~/components/ui/PersonPicker";
import { Button } from "~/components/ui/Button";
import { Card } from "~/components/ui/Card";
import { cn } from "~/lib/cn";
import { Notice } from "~/components/ui/Notice";
import { TextArea } from "~/components/ui/TextArea";
import { Select } from "~/components/ui/floating";
import { Markdown } from "~/components/Markdown";
import { Modal, ModalFooter, ModalHeader } from "~/components/Modal";
import { modalCardClass } from "~/components/os-chrome";
import { DetailRow, OS_DETAIL_CARD, OS_DETAIL_ICON } from "~/components/os-page";
import { ChartStringPanel } from "~/projects/components/ChartStringPanel";
import { InfraSummaryCard } from "~/components/infra/InfraSummaryCard";
import { ChallengeSection } from "~/projects/components/detail/ChallengeSection";
import { DetailsEditOs } from "~/projects/components/detail/DetailsSegments";
import { PartnersSection } from "~/projects/components/detail/PartnersSection";
import { type LoaderData } from "~/projects/components/detail/types";
import { Links } from "~/projects/components/detail/overview/Links";
import { Schedule } from "~/projects/components/detail/overview/Schedule";
import { SECTION } from "~/projects/components/detail/overview/section";
import { Team } from "~/projects/components/detail/overview/Team";
import { WhatsNew } from "~/projects/components/detail/overview/WhatsNew";
import { pickOverviewTeam, termProgress, type ScheduleItem } from "~/projects/lib/overview";

const INLINE_LINK = "text-foreground underline decoration-border underline-offset-2 hover:decoration-current";
function EditButton({ label, onClick }: { label: string; onClick: () => void }) {
  return (
    <Button variant="secondary" size="sm" aria-label={label} onClick={onClick}>
      <Pencil className="size-icon-sm" aria-hidden />
      Edit
    </Button>
  );
}

function DescriptionForm({ description, onClose }: { description: string | null; onClose: () => void }) {
  const { saving, error, onSubmit } = useCloseOnSave(onClose);
  return (
    <Form method="post" className="os-form flex flex-col gap-3" onSubmit={onSubmit}>
      <input type="hidden" name="intent" value="description" />
      <TextArea
        name="description"
        aria-label="Description"
        rows={6}
        defaultValue={description ?? ""}
        placeholder="What the project is and who it is for. Markdown works here."
        autoFocus
      />
      {error && <Notice tone="danger">{error}</Notice>}
      <div className="flex justify-end gap-2">
        <Button type="button" variant="ghost" onClick={onClose}>
          Cancel
        </Button>
        <Button type="submit" pending={saving}>
          Save
        </Button>
      </div>
    </Form>
  );
}

function About({ project, canEdit }: { project: LoaderData["project"]; canEdit: boolean }) {
  const [editing, setEditing] = useState(false);
  const close = useCallback(() => setEditing(false), []);
  return (
    <section className={cn(SECTION, "order-1")}>
      <SectionHeading
        title="About"
        actions={canEdit && !editing && <EditButton label="Edit description" onClick={() => setEditing(true)} />}
      />
      <Card className="p-4">
        {editing ? (
          <DescriptionForm description={project.description} onClose={close} />
        ) : project.description ? (
          <div className="max-w-reading text-sm leading-relaxed text-foreground">
            <Markdown>{project.description}</Markdown>
          </div>
        ) : (
          <p className="text-sm text-muted-foreground">No description yet.</p>
        )}
      </Card>
    </section>
  );
}

function CoreRow({ label, detail, action }: { label: string; detail: ReactNode; action?: ReactNode }) {
  return (
    <div className="flex items-center justify-between gap-4 p-4">
      <div className="min-w-0">
        <div className="text-sm font-medium text-foreground">{label}</div>
        <div className="text-xs text-muted-foreground">{detail}</div>
      </div>
      {action}
    </div>
  );
}

type PiTerm = { id: string; code: string; pi: { userId: string; name: string } | null };

function ForCore({
  project,
  chartStrings,
  currentTerm,
  piTerm,
  renewalDecisionDueAt,
  onChartStrings,
  onPartners,
  onChangePi,
}: {
  project: LoaderData["project"];
  chartStrings: LoaderData["chartStrings"];
  currentTerm: LoaderData["currentTerm"];
  piTerm: PiTerm | null;
  renewalDecisionDueAt: string | null;
  onChartStrings: () => void;
  onPartners: (() => void) | null;
  onChangePi: () => void;
}) {
  const current = currentTerm
    ? chartStrings.find((c) => c.isCurrent && c.termId === currentTerm.id)
    : undefined;
  const earlier = new Set(
    chartStrings.filter((c) => c.termId !== currentTerm?.id).map((c) => c.termId),
  ).size;
  const chartDetail = [
    current?.type,
    currentTerm && (current ? currentTerm.code : `None for ${currentTerm.code}`),
    earlier > 0 && `${earlier} earlier ${earlier === 1 ? "term" : "terms"}`,
  ]
    .filter(Boolean)
    .join(", ");
  const partners = currentPartners(project).map((p) => p.org.name);
  return (
    <section className={cn(SECTION, "order-8")}>
      <SectionHeading
        title="For Core"
        hint="Only Core sees this"
        link={{ label: "Activity log", to: `/admin/insights/audit-log?targetId=${encodeURIComponent(project.id)}` }}
      />
      <Card className="divide-y divide-border">
        <CoreRow
          label="Payroll chart string"
          detail={
            <>
              {current && <span className="block break-all font-mono text-sm text-foreground">{current.normalized}</span>}
              {chartDetail || EMPTY_VALUE}
            </>
          }
          action={
            <Button variant="secondary" size="sm" aria-label="Manage chart strings" onClick={onChartStrings}>
              Manage
            </Button>
          }
        />
        {onPartners && (
          <CoreRow
            label="Partners"
            detail={partners.join(", ") || "No partner yet"}
            action={
              <Button variant="secondary" size="sm" aria-label="Manage partners" onClick={onPartners}>
                Manage
              </Button>
            }
          />
        )}
        {piTerm && (
          <CoreRow
            label="Principal investigator"
            detail={`${piTerm.pi?.name ?? "Nobody"}, ${piTerm.code}`}
            action={
              <Button
                variant="secondary"
                size="sm"
                aria-label={`${piTerm.pi ? "Change" : "Assign"} principal investigator`}
                onClick={onChangePi}
              >
                {piTerm.pi ? "Change" : "Assign"}
              </Button>
            }
          />
        )}
        {renewalDecisionDueAt && (
          <CoreRow label="Renewal" detail={`Decision due ${formatDateShort(renewalDecisionDueAt, "UTC")}`} />
        )}
      </Card>
    </section>
  );
}

function currentPartners(project: LoaderData["project"]) {
  return project.partners.filter((p) => !p.endedAt);
}

function Mail({ address, children }: { address: string; children?: ReactNode }) {
  return (
    <a href={`mailto:${address}`} className={cn(INLINE_LINK, "break-words [overflow-wrap:anywhere]")}>
      {children ?? address}
    </a>
  );
}

function ProjectDetails({
  project,
  pi,
  term,
  isCore,
  canEdit,
  onEdit,
}: {
  project: LoaderData["project"];
  pi: PiTerm["pi"];
  term: string;
  isCore: boolean;
  canEdit: boolean;
  onEdit: () => void;
}) {
  const partners = currentPartners(project);
  const contacts = partners.flatMap((p) => p.org.contacts);
  return (
    <section className={cn(SECTION, "order-7")}>
      <SectionHeading title="Details" actions={canEdit && <EditButton label="Edit project details" onClick={onEdit} />} />
      <div className={OS_DETAIL_CARD}>
        {partners.length > 0 && (
          <DetailRow icon={<Building2 className={OS_DETAIL_ICON} />} label="Partner">
            <span className="flex flex-col items-end gap-1">
              {partners.map((p) => (
                <Link
                  key={p.id}
                  to={isCore ? `/core/partners/orgs/${p.org.id}` : `/projects/${project.id}/partner-view`}
                  className={INLINE_LINK}
                >
                  {p.org.name}
                </Link>
              ))}
            </span>
          </DetailRow>
        )}
        {contacts.length > 0 && (
          <DetailRow icon={<UserRound className={OS_DETAIL_ICON} />} label={contacts.length === 1 ? "Partner contact" : "Partner contacts"}>
            <span className="flex flex-col items-end gap-1">
              {contacts.map((c) => (
                <span key={c.id}>
                  {c.email ? <Mail address={c.email}>{c.name}</Mail> : c.name}
                  {c.displayRole && <span className="block text-xs text-muted-foreground">{c.displayRole}</span>}
                </span>
              ))}
            </span>
          </DetailRow>
        )}
        {pi && (
          <DetailRow icon={<GraduationCap className={OS_DETAIL_ICON} />} label="Principal investigator">
            <Link to={`/members/${pi.userId}`} className={INLINE_LINK}>
              {pi.name}
            </Link>
          </DetailRow>
        )}
        <DetailRow icon={<CalendarDays className={OS_DETAIL_ICON} />} label="Term">
          {term}
        </DetailRow>
        {project.teamGroupEmail && (
          <DetailRow icon={<Users className={OS_DETAIL_ICON} />} label="Team email">
            <Mail address={project.teamGroupEmail} />
          </DetailRow>
        )}
        {project.calendarEmail && (
          <DetailRow icon={<AtSign className={OS_DETAIL_ICON} />} label="Calendar">
            <Mail address={project.calendarEmail} />
          </DetailRow>
        )}
        {project.githubTeamSlug && (
          <DetailRow icon={<Github className={OS_DETAIL_ICON} />} label="GitHub team">
            {project.githubTeamSlug}
          </DetailRow>
        )}
      </div>
    </section>
  );
}

function useCloseOnSave(onClose: () => void) {
  const saving = useNavigation().state !== "idle";
  const error = useActionData<{ error?: string }>()?.error;
  const [sent, setSent] = useState(false);
  const started = useRef(false);
  useEffect(() => {
    if (saving) {
      started.current = sent;
      return;
    }
    if (!started.current) return;
    started.current = false;
    if (!error) onClose();
  }, [saving, sent, error, onClose]);
  return { saving: saving && sent, error: sent && !saving ? error : undefined, onSubmit: () => setSent(true) };
}

function ChangePiDialog({
  terms,
  pisByTerm,
  coreMembers,
  onClose,
}: {
  terms: LoaderData["plannedTerms"];
  pisByTerm: LoaderData["pisByTerm"];
  coreMembers: LoaderData["coreMembers"];
  onClose: () => void;
}) {
  const { saving, error, onSubmit } = useCloseOnSave(onClose);
  const [termId, setTermId] = useState(terms[0]!.id);
  const pi = pisByTerm[termId] ?? null;
  const options = [
    { value: "", label: "No principal investigator" },
    ...(pi && !coreMembers.some((m) => m.userId === pi.userId) ? [{ value: pi.userId, label: pi.name }] : []),
    ...coreMembers.map((m) => personOption({ id: m.userId, name: m.name, photoUrl: m.photoUrl })),
  ];
  return (
    <Modal open onClose={onClose} labelledBy="overview-pi-title" containerClassName={modalCardClass("small")}>
      <Form method="post" className="os-form" onSubmit={onSubmit}>
        <ModalHeader
          titleId="overview-pi-title"
          title={terms.length > 1 ? "Principal investigator" : `Principal investigator for ${terms[0]!.code}`}
          onClose={onClose}
        />
        <input type="hidden" name="intent" value="pi" />
        <input type="hidden" name="termId" value={termId} />
        {terms.length > 1 && (
          <Select
            ariaLabel="Term"
            value={termId}
            onChange={setTermId}
            options={terms.map((t) => ({ value: t.id, label: t.code }))}
          />
        )}
        <Select
          key={termId}
          name="piUserId"
          ariaLabel="Principal investigator"
          defaultValue={pi?.userId ?? ""}
          options={options}
        />
        {error && <Notice tone="danger">{error}</Notice>}
        <ModalFooter onCancel={onClose}>
          <Button type="submit" pending={saving}>
            Save
          </Button>
        </ModalFooter>
      </Form>
    </Modal>
  );
}

function DetailsDialog({
  project,
  canEditIntegrations,
  onClose,
}: {
  project: LoaderData["project"];
  canEditIntegrations: boolean;
  onClose: () => void;
}) {
  const { saving, error, onSubmit } = useCloseOnSave(onClose);
  return (
    <Modal open onClose={onClose} labelledBy="overview-details-title" containerClassName={modalCardClass("large")}>
      <Form method="post" className="os-form w-full" onSubmit={onSubmit}>
        <ModalHeader titleId="overview-details-title" title="Links and details" onClose={onClose} />
        <input type="hidden" name="intent" value="details" />
        <DetailsEditOs project={project} canEditFinance={canEditIntegrations} canEditIntegrations={canEditIntegrations} />
        {error && <Notice tone="danger">{error}</Notice>}
        <ModalFooter onCancel={onClose}>
          <Button type="submit" pending={saving}>
            Save
          </Button>
        </ModalFooter>
      </Form>
    </Modal>
  );
}

export function ProjectOverview({
  project,
  teams,
  canEdit,
  canEditFinance,
  canManagePartners,
  linkablePartnerOrgs,
  domainScopeGrid,
  plannedTerms,
  pisByTerm,
  coreMembers,
  currentTerm,
  chartStrings,
  allTermOptions,
  infra,
  overview,
  keyDocuments,
  schedule,
  whatsNew,
  currentUserId,
}: {
  project: LoaderData["project"];
  teams: LoaderData["teams"];
  canEdit: boolean;
  canEditFinance: boolean;
  canManagePartners: boolean;
  linkablePartnerOrgs: LoaderData["linkablePartnerOrgs"];
  domainScopeGrid: LoaderData["domainScopeGrid"];
  plannedTerms: LoaderData["plannedTerms"];
  pisByTerm: LoaderData["pisByTerm"];
  coreMembers: LoaderData["coreMembers"];
  currentTerm: LoaderData["currentTerm"];
  chartStrings: LoaderData["chartStrings"];
  allTermOptions: LoaderData["allTermOptions"];
  infra: LoaderData["infra"];
  overview: LoaderData["overview"];
  keyDocuments: LoaderData["keyDocuments"];
  schedule: ScheduleItem[];
  whatsNew: LoaderData["whatsNew"];
  currentUserId: string;
}) {
  const [editingDetails, setEditingDetails] = useState(false);
  const [managingPartners, setManagingPartners] = useState(false);
  const [changingPi, setChangingPi] = useState(false);
  const [chartOpen, setChartOpen] = useState(false);
  const viewerDomainIds = teams
    .find((t) => t.code === currentTerm?.code)
    ?.members.filter((m) => m.userId === currentUserId)
    .map((m) => m.domainId);
  const shownCode = pickOverviewTeam(teams, currentTerm).team?.code;
  const shownTerm =
    plannedTerms.find((t) => t.id === currentTerm?.id) ?? plannedTerms.find((t) => t.code === shownCode) ?? null;
  const shownPi: PiTerm | null = shownTerm
    ? { id: shownTerm.id, code: shownTerm.code, pi: pisByTerm[shownTerm.id] ?? null }
    : null;
  const piTerms = shownTerm ? plannedTerms.filter((t) => t.sortKey >= shownTerm.sortKey).sort((a, b) => a.sortKey - b.sortKey) : [];

  return (
    <div className="flex flex-col gap-6 lg:grid lg:grid-cols-[minmax(0,1fr)_320px] lg:items-start">
      <div className="contents min-w-0 lg:flex lg:flex-col lg:gap-6">
        <About project={project} canEdit={canEdit} />
        {canEdit && (
          <ChallengeSection
            className={cn(SECTION, "order-2")}
            currentTerm={currentTerm}
            plannedTerms={plannedTerms}
            domainScopeGrid={domainScopeGrid}
            openDomainIds={viewerDomainIds}
          />
        )}
        <WhatsNew items={whatsNew} className="order-5" />
        <Team teams={teams} currentTerm={currentTerm} className="order-6" />
        {canEditFinance && (
          <ForCore
            project={project}
            chartStrings={chartStrings}
            currentTerm={currentTerm}
            piTerm={shownPi}
            renewalDecisionDueAt={overview.renewalDecisionDueAt}
            onChartStrings={() => setChartOpen(true)}
            onPartners={canManagePartners ? () => setManagingPartners(true) : null}
            onChangePi={() => setChangingPi(true)}
          />
        )}
      </div>

      <aside className="contents min-w-0 lg:flex lg:flex-col lg:gap-6">
        <Links
          project={project}
          documents={keyDocuments}
          canEdit={canEdit}
          onAdd={() => setEditingDetails(true)}
          className="order-3"
        />
        {(canEdit || schedule.length > 0) && <Schedule items={schedule} className="order-4" />}
        <ProjectDetails
          project={project}
          pi={shownPi?.pi ?? null}
          term={termProgress(plannedTerms, project.termCount, currentTerm)}
          isCore={canEditFinance}
          canEdit={canEdit}
          onEdit={() => setEditingDetails(true)}
        />
        <div className="order-9 empty:hidden lg:order-none">
          <InfraSummaryCard projectId={project.id} card={infra.card} setupErrors={infra.setupErrors} />
        </div>
      </aside>

      {editingDetails && (
        <DetailsDialog project={project} canEditIntegrations={canEditFinance} onClose={() => setEditingDetails(false)} />
      )}
      {managingPartners && (
        <Modal
          open
          onClose={() => setManagingPartners(false)}
          labelledBy="overview-partners-title"
          containerClassName={modalCardClass("large")}
        >
          <ModalHeader titleId="overview-partners-title" title="Manage partners" onClose={() => setManagingPartners(false)} />
          <PartnersSection
            partners={project.partners}
            linkablePartnerOrgs={linkablePartnerOrgs}
            canManage={canManagePartners}
          />
        </Modal>
      )}
      {changingPi && piTerms.length > 0 && (
        <ChangePiDialog
          terms={piTerms}
          pisByTerm={pisByTerm}
          coreMembers={coreMembers}
          onClose={() => setChangingPi(false)}
        />
      )}
      {chartOpen && (
        <Modal
          open
          onClose={() => setChartOpen(false)}
          labelledBy="overview-chart-title"
          containerClassName={modalCardClass("large")}
        >
          <ModalHeader titleId="overview-chart-title" title="Payroll chart strings" onClose={() => setChartOpen(false)} />
          <ChartStringPanel
            chartStrings={chartStrings}
            termOptions={allTermOptions}
            currentTermId={currentTerm?.id ?? null}
          />
        </Modal>
      )}
    </div>
  );
}
