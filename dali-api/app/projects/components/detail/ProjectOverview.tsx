import { EMPTY_VALUE } from "~/components/ui/EmptyValue";
import { SectionHeading } from "~/components/SectionHeading";
import { formatDay, formatDateShort } from "~/lib/display";
import { Fragment, useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { personOption } from "~/components/ui/PersonPicker";
import { Form, useActionData, useNavigation } from "react-router";
import { ArrowUpRight, CalendarDays, Figma, Github, Globe, Mail, Pencil, Plus, Slack, Users, type LucideIcon } from "lucide-react";
import { Button } from "~/components/ui/Button";
import { Card } from "~/components/ui/Card";
import { cn } from "~/lib/cn";
import { Notice } from "~/components/ui/Notice";
import { TextArea } from "~/components/ui/TextArea";
import { Select } from "~/components/ui/floating";
import { Markdown } from "~/components/Markdown";
import { Modal, ModalFooter, ModalHeader } from "~/components/Modal";
import { modalCardClass } from "~/components/os-chrome";
import { useUserTimeZone } from "~/hooks/useUserTimeZone";
import { ChartStringPanel } from "~/projects/components/ChartStringPanel";
import { InfraSummaryCard } from "~/components/infra/InfraSummaryCard";
import { ChallengeSection } from "~/projects/components/detail/ChallengeSection";
import { DetailsEditOs } from "~/projects/components/detail/DetailsSegments";
import { PartnersSection } from "~/projects/components/detail/PartnersSection";
import { type LoaderData } from "~/projects/components/detail/types";
import { ACTIVITY_LABELS } from "~/projects/components/detail/constants";
import { ComingUp } from "~/projects/components/detail/overview/ComingUp";
import { People } from "~/projects/components/detail/overview/People";
import { SprintPulse } from "~/projects/components/detail/overview/SprintPulse";
import { OrgAvatar } from "~/partners/components/org/OrgAvatar";
import { DetailRow, OS_DETAIL_CARD, OS_DETAIL_ICON } from "~/components/os-page";
import { relativeTime } from "~/lib/relative-time";
import { buildLinkChips, type ComingUpItem, type LinkChipKind, type SprintPulse as SprintPulseData } from "~/projects/lib/overview";

const CHIP_ICONS: Record<LinkChipKind, LucideIcon> = {
  deployment: Globe,
  slack: Slack,
  repo: Github,
  figma: Figma,
};

const INLINE_LINK = "text-foreground underline decoration-border underline-offset-2 hover:decoration-current";
const LINK_ROW = "flex min-h-[36px] items-center gap-2.5 px-4 text-sm text-foreground touch:min-h-[40px]";
const SECTION = "flex min-w-0 flex-col gap-2 lg:order-none";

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

function Links({ project, canEdit, onAdd }: { project: LoaderData["project"]; canEdit: boolean; onAdd: () => void }) {
  const chips = buildLinkChips(project);
  return (
    <section className={cn(SECTION, "order-2")}>
      <SectionHeading
        title="Links"
        actions={
          canEdit && (
            <Button variant="secondary" size="sm" onClick={onAdd}>
              <Plus className="size-icon-sm" aria-hidden />
              Add link
            </Button>
          )
        }
      />
      <Card className="overflow-hidden">
        {chips.length === 0 ? (
          <p className="p-4 text-sm text-muted-foreground">No links yet.</p>
        ) : (
          <ul className="py-1.5" aria-label="Links">
            {chips.map((chip) => {
              const Icon = CHIP_ICONS[chip.kind];
              const label = (
                <>
                  <Icon className="size-icon shrink-0 text-muted-foreground" aria-hidden />
                  <span className="min-w-0 truncate">{chip.label}</span>
                </>
              );
              return (
                <li key={chip.key}>
                  {chip.href ? (
                    <a
                      href={chip.href}
                      target="_blank"
                      rel="noreferrer"
                      className={cn(LINK_ROW, "group font-medium transition-colors hover:bg-os-hover")}
                    >
                      {label}
                      <ArrowUpRight
                        className="ml-auto size-icon-sm shrink-0 text-os-muted transition-transform motion-safe:group-hover:-translate-y-0.5 motion-safe:group-hover:translate-x-0.5"
                        aria-hidden
                      />
                    </a>
                  ) : (
                    <span className={LINK_ROW}>{label}</span>
                  )}
                  {chip.kind === "deployment" && project.deploymentUrlPartnerVisible && (
                    <p className="pb-1.5 pl-[42px] pr-4 text-xs text-muted-foreground">Partners can open this link</p>
                  )}
                </li>
              );
            })}
          </ul>
        )}
      </Card>
    </section>
  );
}

function ForCore({
  projectId,
  chartStrings,
  currentTerm,
  onManage,
}: {
  projectId: string;
  chartStrings: LoaderData["chartStrings"];
  currentTerm: LoaderData["currentTerm"];
  onManage: () => void;
}) {
  const current = currentTerm
    ? chartStrings.find((c) => c.isCurrent && c.termId === currentTerm.id)
    : undefined;
  const earlier = new Set(
    chartStrings.filter((c) => c.termId !== currentTerm?.id).map((c) => c.termId),
  ).size;
  const detail = [
    current?.type,
    currentTerm && (current ? currentTerm.code : `None for ${currentTerm.code}`),
    earlier > 0 && `${earlier} earlier ${earlier === 1 ? "term" : "terms"}`,
  ]
    .filter(Boolean)
    .join(", ");
  return (
    <section className={cn(SECTION, "order-9")}>
      <SectionHeading
        title="For Core"
        hint="Only Core sees this"
        link={{ label: "Activity log", to: `/admin/insights/audit-log?targetId=${encodeURIComponent(projectId)}` }}
      />
      <Card className="flex items-center justify-between gap-4 p-4">
        <div className="min-w-0">
          <div className="text-sm font-medium text-foreground">Payroll chart string</div>
          {current && <div className="break-all font-mono text-sm text-foreground">{current.normalized}</div>}
          <div className="text-xs text-muted-foreground">{detail || EMPTY_VALUE}</div>
        </div>
        <Button variant="secondary" size="sm" onClick={onManage}>
          Manage
        </Button>
      </Card>
    </section>
  );
}

function Partner({
  project,
  overview,
  isCore,
  canManage,
  onManage,
}: {
  project: LoaderData["project"];
  overview: LoaderData["overview"];
  isCore: boolean;
  canManage: boolean;
  onManage: () => void;
}) {
  const tz = useUserTimeZone();
  const partners = project.partners.filter((p) => !p.endedAt);
  if (partners.length === 0 && !canManage) return null;
  const facts: Fact[] = [];
  if (overview.partnerCheckInAt) {
    facts.push({ label: "Next check-in", value: formatDay(overview.partnerCheckInAt, tz) });
  }
  if (isCore && overview.renewalDecisionDueAt) {
    facts.push({ label: "Renewal", value: `Decision due ${formatDateShort(overview.renewalDecisionDueAt, "UTC")}` });
  }
  return (
    <section className={cn(SECTION, "order-7")}>
      <SectionHeading
        title="Partner"
        link={
          partners[0] && {
            label: "Partner page",
            to: isCore ? `/core/partners/orgs/${partners[0].org.id}` : `/projects/${project.id}/partner-view`,
          }
        }
        actions={
          canManage && (
            <Button variant="secondary" size="sm" aria-label="Manage partners" onClick={onManage}>
              Manage
            </Button>
          )
        }
      />
      <Card className="flex flex-col gap-4 p-4">
        {partners.length === 0 && <p className="text-sm text-muted-foreground">No partner yet.</p>}
        {partners.map((p) => (
          <div key={p.id} className="flex items-center gap-3">
            <OrgAvatar org={p.org} />
            <div className="min-w-0">
              <div className="truncate text-sm font-medium text-foreground">{p.org.name}</div>
              {p.org.contacts.map((c, i) => (
                <div key={c.id} className="truncate text-xs text-muted-foreground">
                  {i === 0 && "Contact: "}
                  {c.email ? (
                    <a href={`mailto:${c.email}`} className="hover:text-foreground hover:underline">
                      {c.name}
                    </a>
                  ) : (
                    c.name
                  )}
                  {c.displayRole && `, ${c.displayRole}`}
                </div>
              ))}
            </div>
          </div>
        ))}
        {facts.length > 0 && <Facts facts={facts} />}
      </Card>
    </section>
  );
}

type Fact = { label: string; value: ReactNode };

function Facts({ facts }: { facts: Fact[] }) {
  return (
    <dl className="grid grid-cols-[112px_minmax(0,1fr)] gap-x-3 gap-y-2 text-sm">
      {facts.map((f) => (
        <Fragment key={f.label}>
          <dt className="text-muted-foreground">{f.label}</dt>
          <dd className="min-w-0 break-words text-foreground">{f.value || EMPTY_VALUE}</dd>
        </Fragment>
      ))}
    </dl>
  );
}

function ProjectDetails({
  project,
  canEdit,
  onEdit,
}: {
  project: LoaderData["project"];
  canEdit: boolean;
  onEdit: () => void;
}) {
  const mail = (address: string | null) =>
    address ? (
      <a href={`mailto:${address}`} className={cn(INLINE_LINK, "break-all")}>
        {address}
      </a>
    ) : (
      EMPTY_VALUE
    );
  return (
    <section className={cn(SECTION, "order-10")}>
      <SectionHeading title="Details" actions={canEdit && <EditButton label="Edit project details" onClick={onEdit} />} />
      <div className={OS_DETAIL_CARD}>
        <DetailRow icon={<Mail className={OS_DETAIL_ICON} />} label="Calendar">
          {mail(project.calendarEmail)}
        </DetailRow>
        <DetailRow icon={<Users className={OS_DETAIL_ICON} />} label="Team email">
          {mail(project.teamGroupEmail)}
        </DetailRow>
        <DetailRow icon={<Github className={OS_DETAIL_ICON} />} label="GitHub team">
          {project.githubTeamSlug || EMPTY_VALUE}
        </DetailRow>
        <DetailRow icon={<CalendarDays className={OS_DETAIL_ICON} />} label="Terms required">
          {project.termCount}
        </DetailRow>
      </div>
    </section>
  );
}

function RecentActivity({ activity }: { activity: LoaderData["recentActivity"] }) {
  return (
    <section className={cn(SECTION, "order-8")}>
      <SectionHeading title="Recent activity" />
      <Card className="p-4">
        <ul className="flex flex-col gap-2">
          {activity.map((a) => (
            <li key={a.id} className="flex items-baseline justify-between gap-4 text-sm text-muted-foreground">
              <span className="min-w-0">
                <span className="font-medium text-foreground">{a.actorName}</span> {ACTIVITY_LABELS[a.action] ?? a.action}
              </span>
              <span className="shrink-0 text-xs text-os-muted">{relativeTime(a.createdAt)}</span>
            </li>
          ))}
        </ul>
      </Card>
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
  termId,
  termCode,
  pi,
  coreMembers,
  onClose,
}: {
  termId: string;
  termCode: string;
  pi: { userId: string; name: string } | null;
  coreMembers: LoaderData["coreMembers"];
  onClose: () => void;
}) {
  const { saving, error, onSubmit } = useCloseOnSave(onClose);
  const options = [
    { value: "", label: "No principal investigator" },
    ...(pi && !coreMembers.some((m) => m.userId === pi.userId) ? [{ value: pi.userId, label: pi.name }] : []),
    ...coreMembers.map((m) => personOption({ id: m.userId, name: m.name, photoUrl: m.photoUrl })),
  ];
  return (
    <Modal open onClose={onClose} labelledBy="overview-pi-title" containerClassName={modalCardClass("small")}>
      <Form method="post" className="os-form" onSubmit={onSubmit}>
        <ModalHeader titleId="overview-pi-title" title={`Principal investigator for ${termCode}`} onClose={onClose} />
        <input type="hidden" name="intent" value="pi" />
        <input type="hidden" name="termId" value={termId} />
        <Select name="piUserId" ariaLabel="Principal investigator" defaultValue={pi?.userId ?? ""} options={options} />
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
  pulse,
  comingUp,
  recentActivity,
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
  pulse: SprintPulseData | null;
  comingUp: ComingUpItem[];
  recentActivity: LoaderData["recentActivity"];
  currentUserId: string;
}) {
  const [editingDetails, setEditingDetails] = useState(false);
  const [managingPartners, setManagingPartners] = useState(false);
  const [piTermId, setPiTermId] = useState<string | null>(null);
  const [chartOpen, setChartOpen] = useState(false);
  const viewerDomainIds = teams
    .find((t) => t.code === currentTerm?.code)
    ?.members.filter((m) => m.userId === currentUserId)
    .map((m) => m.domainId);
  const piTerm = piTermId ? plannedTerms.find((t) => t.id === piTermId) : undefined;

  return (
    <div className="flex flex-col gap-6 lg:grid lg:grid-cols-[minmax(0,1fr)_320px] lg:items-start">
      <div className="contents min-w-0 lg:flex lg:flex-col lg:gap-6">
        <About project={project} canEdit={canEdit} />
        {pulse && (
          <SprintPulse projectId={project.id} pulse={pulse} userId={currentUserId} className={cn(SECTION, "order-3")} />
        )}
        <ChallengeSection
          className={cn(SECTION, "order-5")}
          currentTerm={currentTerm}
          plannedTerms={plannedTerms}
          domainScopeGrid={domainScopeGrid}
          openDomainIds={viewerDomainIds}
        />
        <People
          className={cn(SECTION, "order-6")}
          teams={teams}
          currentTerm={currentTerm}
          plannedTerms={plannedTerms}
          pisByTerm={pisByTerm}
          canChangePi={canEditFinance}
          onChangePi={setPiTermId}
        />
        {canEdit && recentActivity.length > 0 && <RecentActivity activity={recentActivity} />}
        {canEditFinance && (
          <ForCore projectId={project.id} chartStrings={chartStrings} currentTerm={currentTerm} onManage={() => setChartOpen(true)} />
        )}
      </div>

      <aside className="contents min-w-0 lg:flex lg:flex-col lg:gap-6">
        <Links project={project} canEdit={canEdit} onAdd={() => setEditingDetails(true)} />
        {(canEdit || comingUp.length > 0) && <ComingUp items={comingUp} className={cn(SECTION, "order-4")} />}
        <Partner
          project={project}
          overview={overview}
          isCore={canEditFinance}
          canManage={canManagePartners}
          onManage={() => setManagingPartners(true)}
        />
        <ProjectDetails project={project} canEdit={canEdit} onEdit={() => setEditingDetails(true)} />
        <div className="order-11 empty:hidden lg:order-none">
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
      {piTerm && (
        <ChangePiDialog
          termId={piTerm.id}
          termCode={piTerm.code}
          pi={pisByTerm[piTerm.id] ?? null}
          coreMembers={coreMembers}
          onClose={() => setPiTermId(null)}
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
