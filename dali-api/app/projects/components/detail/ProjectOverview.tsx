import { EMPTY_VALUE } from "~/components/ui/EmptyValue";
import { SectionHeading } from "~/components/SectionHeading";
import { formatDay, formatDateShort } from "~/lib/display";
import { Fragment, useEffect, useRef, useState, type ReactNode } from "react";
import { personOption } from "~/components/ui/PersonPicker";
import { Form, useActionData, useNavigation } from "react-router";
import { ChevronRight, Figma, Github, Globe, Pencil, Plus, Slack, type LucideIcon } from "lucide-react";
import { Avatar } from "~/components/ui/Avatar";
import { Button } from "~/components/ui/Button";
import { Card } from "~/components/ui/Card";
import { cn } from "~/lib/cn";
import { Notice } from "~/components/ui/Notice";
import { Pill } from "~/components/ui/Pill";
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
import {
  buildLinkChips,
  pickOverviewTeam,
  type LinkChipKind,
} from "~/projects/lib/overview";

const CHIP_ICONS: Record<LinkChipKind, LucideIcon> = {
  deployment: Globe,
  slack: Slack,
  repo: Github,
  figma: Figma,
};

const INLINE_LINK = "text-foreground underline decoration-border underline-offset-2 hover:decoration-current";
const SECTION = "flex min-w-0 flex-col gap-2 lg:order-none";
const MEMBER_ROW =
  "grid grid-cols-[30px_minmax(0,1fr)_auto] items-center gap-x-3 px-4 py-2.5 sm:grid-cols-[30px_minmax(0,1fr)_160px_88px]";

function EditButton({ label, onClick }: { label: string; onClick: () => void }) {
  return (
    <Button variant="secondary" size="sm" aria-label={label} onClick={onClick}>
      <Pencil className="size-icon-sm" aria-hidden />
      Edit
    </Button>
  );
}

function About({ project, canEdit }: { project: LoaderData["project"]; canEdit: boolean }) {
  const [editing, setEditing] = useState(false);
  return (
    <section className={cn(SECTION, "order-1")}>
      <SectionHeading
        title="About"
        actions={canEdit && !editing && <EditButton label="Edit description" onClick={() => setEditing(true)} />}
      />
      <Card className="p-4">
        {editing ? (
          <Form method="post" className="os-form flex flex-col gap-3" onSubmit={() => setEditing(false)}>
            <input type="hidden" name="intent" value="description" />
            <TextArea
              name="description"
              aria-label="Description"
              rows={6}
              defaultValue={project.description ?? ""}
              placeholder="What the project is and who it is for. Markdown works here."
              autoFocus
            />
            <div className="flex justify-end gap-2">
              <Button type="button" variant="ghost" onClick={() => setEditing(false)}>
                Cancel
              </Button>
              <Button type="submit">Save</Button>
            </div>
          </Form>
        ) : project.description ? (
          <div className="text-base leading-relaxed text-foreground">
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
    <section className={cn(SECTION, "order-5")}>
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
      <Card className="p-4">
        {chips.length === 0 ? (
          <p className="text-sm text-muted-foreground">No links yet.</p>
        ) : (
          <ul className="flex flex-col gap-2.5" aria-label="Links">
            {chips.map((chip) => {
              const Icon = CHIP_ICONS[chip.kind];
              return (
                <li key={chip.key} className="flex min-w-0 items-center gap-2 text-sm">
                  <Icon className="size-icon-sm shrink-0 text-muted-foreground" aria-hidden />
                  {chip.href ? (
                    <a href={chip.href} target="_blank" rel="noreferrer" className={cn(INLINE_LINK, "truncate")}>
                      {chip.label}
                    </a>
                  ) : (
                    <span className="truncate text-foreground">{chip.label}</span>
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

type Team = LoaderData["teams"][number];

function MemberRow({ member }: { member: Team["members"][number] }) {
  return (
    <li className={MEMBER_ROW}>
      <Avatar photoUrl={member.photoUrl} name={member.name} size="sm" />
      <div className="min-w-0">
        <div className="truncate text-sm font-medium text-foreground">{member.name}</div>
        <div className="truncate text-xs text-muted-foreground sm:hidden">{member.domain}</div>
      </div>
      <div className="hidden truncate text-sm text-muted-foreground sm:block">{member.domain}</div>
      <div>{member.level === "P3" && <Pill>Mentor</Pill>}</div>
    </li>
  );
}

function People({
  teams,
  currentTerm,
  plannedTerms,
  pisByTerm,
  canChangePi,
  onChangePi,
}: {
  teams: LoaderData["teams"];
  currentTerm: LoaderData["currentTerm"];
  plannedTerms: LoaderData["plannedTerms"];
  pisByTerm: LoaderData["pisByTerm"];
  canChangePi: boolean;
  onChangePi: (termId: string) => void;
}) {
  const [showPast, setShowPast] = useState(false);
  const { team, note, past } = pickOverviewTeam(teams, currentTerm);
  const piTermId =
    (currentTerm && plannedTerms.some((t) => t.id === currentTerm.id) ? currentTerm.id : null) ??
    plannedTerms.find((t) => t.code === team?.code)?.id ??
    null;
  const pi = piTermId ? (pisByTerm[piTermId] ?? null) : null;
  const count = team?.members.length ?? 0;

  return (
    <section className={cn(SECTION, "order-3")}>
      <SectionHeading
        title="People"
        hint={team ? `${count} ${count === 1 ? "member" : "members"}, ${team.code}` : undefined}
        actions={
          past.length > 0 && (
            <Button variant="secondary" size="sm" onClick={() => setShowPast((v) => !v)}>
              {showPast ? "Hide past terms" : "Past terms"}
            </Button>
          )
        }
      />
      {note && <p className="text-sm text-muted-foreground">{note}</p>}
      <Card className="divide-y divide-border overflow-hidden">
        {(pi || (canChangePi && piTermId)) && (
          <div className="flex min-h-[50px] items-center gap-3 px-4 py-2">
            {pi ? (
              <>
                <Avatar name={pi.name} size="sm" />
                <div className="min-w-0 flex-1">
                  <div className="truncate text-sm font-medium text-foreground">{pi.name}</div>
                  <div className="text-xs text-muted-foreground">Principal investigator</div>
                </div>
              </>
            ) : (
              <div className="flex-1 text-sm text-muted-foreground">No principal investigator</div>
            )}
            {canChangePi && piTermId && (
              <Button variant="secondary" size="sm" onClick={() => onChangePi(piTermId)}>
                {pi ? "Change" : "Assign"}
              </Button>
            )}
          </div>
        )}
        {team ? (
          <ul className="divide-y divide-border">
            {team.members.map((m) => (
              <MemberRow key={m.assignmentId} member={m} />
            ))}
          </ul>
        ) : (
          <p className="p-4 text-sm text-muted-foreground">No team assignments yet.</p>
        )}
      </Card>
      {showPast &&
        past.map((t) => (
          <div key={t.code} className="mt-2 flex flex-col gap-2">
            <h3 className="text-sm font-semibold text-foreground">{t.code}</h3>
            <Card>
              <ul className="divide-y divide-border">
                {t.members.map((m) => (
                  <MemberRow key={m.assignmentId} member={m} />
                ))}
              </ul>
            </Card>
          </div>
        ))}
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
    <section className={cn(SECTION, "order-6")}>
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
    <section className={cn(SECTION, "order-4")}>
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
            <Avatar photoUrl={p.org.logoUrl} name={p.org.name} size="md" />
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

function OutLink({ href, children }: { href: string; children: ReactNode }) {
  const web = href.startsWith("http");
  return (
    <a href={href} {...(web && { target: "_blank", rel: "noreferrer" })} className={INLINE_LINK}>
      {children}
    </a>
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
  const [more, setMore] = useState(false);
  const chips = buildLinkChips(project);
  const links = (kind: LinkChipKind) =>
    chips
      .filter((c) => c.kind === kind)
      .map((c) => (
        <div key={c.key}>{c.href ? <OutLink href={c.href}>{c.label}</OutLink> : c.label}</div>
      ));
  const orNone = (rows: ReactNode[]) => (rows.length > 0 ? rows : null);
  const deployment = orNone(links("deployment"));
  return (
    <section className={cn(SECTION, "order-7")}>
      <SectionHeading title="Project details" actions={canEdit && <EditButton label="Edit project details" onClick={onEdit} />} />
      <Card className="flex flex-col gap-2 p-4">
        <Facts
          facts={[
            {
              label: "Calendar email",
              value: project.calendarEmail && <OutLink href={`mailto:${project.calendarEmail}`}>{project.calendarEmail}</OutLink>,
            },
            { label: "GitHub team", value: project.githubTeamSlug },
            { label: "Slack channel", value: orNone(links("slack")) },
            { label: "Repositories", value: orNone(links("repo")) },
            { label: "Figma", value: orNone(links("figma")) },
            {
              label: "Deployment",
              value: deployment && (
                <>
                  {deployment}
                  {project.deploymentUrlPartnerVisible && (
                    <div className="text-xs text-muted-foreground">Partners can open this link</div>
                  )}
                </>
              ),
            },
          ]}
        />
        <Button variant="ghost" size="sm" className="-ml-2.5 self-start text-muted-foreground" aria-expanded={more} onClick={() => setMore((v) => !v)}>
          <ChevronRight className={cn("size-icon-sm transition-transform", more && "rotate-90")} aria-hidden />
          Additional details
        </Button>
        {more && (
          <Facts
            facts={[
              {
                label: "Team email",
                value: project.teamGroupEmail && <OutLink href={`mailto:${project.teamGroupEmail}`}>{project.teamGroupEmail}</OutLink>,
              },
              { label: "Terms required", value: `${project.termCount} ${project.termCount === 1 ? "term" : "terms"}` },
            ]}
          />
        )}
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
}) {
  const [editingDetails, setEditingDetails] = useState(false);
  const [managingPartners, setManagingPartners] = useState(false);
  const [piTermId, setPiTermId] = useState<string | null>(null);
  const [chartOpen, setChartOpen] = useState(false);
  const piTerm = piTermId ? plannedTerms.find((t) => t.id === piTermId) : undefined;

  return (
    <div className="flex flex-col gap-6 lg:grid lg:grid-cols-[minmax(0,1fr)_320px] lg:items-start">
      <div className="contents min-w-0 lg:flex lg:flex-col lg:gap-6">
        <About project={project} canEdit={canEdit} />
        <ChallengeSection
          className={cn(SECTION, "order-2")}
          currentTerm={currentTerm}
          plannedTerms={plannedTerms}
          domainScopeGrid={domainScopeGrid}
        />
        <People
          teams={teams}
          currentTerm={currentTerm}
          plannedTerms={plannedTerms}
          pisByTerm={pisByTerm}
          canChangePi={canEditFinance}
          onChangePi={setPiTermId}
        />
        {canEditFinance && (
          <ForCore projectId={project.id} chartStrings={chartStrings} currentTerm={currentTerm} onManage={() => setChartOpen(true)} />
        )}
      </div>

      <aside className="contents min-w-0 lg:flex lg:flex-col lg:gap-6">
        <Partner
          project={project}
          overview={overview}
          isCore={canEditFinance}
          canManage={canManagePartners}
          onManage={() => setManagingPartners(true)}
        />
        <Links project={project} canEdit={canEdit} onAdd={() => setEditingDetails(true)} />
        <ProjectDetails project={project} canEdit={canEdit} onEdit={() => setEditingDetails(true)} />
        <div className="order-8 empty:hidden lg:order-none">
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
