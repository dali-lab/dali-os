import { formatDay, formatDateShort } from "~/lib/display";
import { useState, type ReactNode } from "react";
import { personOption } from "~/components/ui/PersonPicker";
import { Form, Link } from "react-router";
import { ChevronDown, ChevronRight, Figma, Github, Globe, Plus, Slack, type LucideIcon } from "lucide-react";
import { Avatar } from "~/components/ui/Avatar";
import { Button } from "~/components/ui/Button";
import { Pill } from "~/components/ui/Pill";
import { TextArea } from "~/components/ui/TextArea";
import { Select } from "~/components/ui/floating";
import { Markdown } from "~/components/Markdown";
import { Modal, ModalFooter, ModalHeader } from "~/components/Modal";
import { modalCardClass, useOsChrome } from "~/components/os-chrome";
import { useUserTimeZone } from "~/hooks/useUserTimeZone";
import { ChartStringPanel } from "~/projects/components/ChartStringPanel";
import { InfraSummaryCard } from "~/components/infra/InfraSummaryCard";
import { ChallengeSection } from "~/projects/components/detail/ChallengeSection";
import { DetailsEditOs, DetailsSegment } from "~/projects/components/detail/DetailsSegments";
import { PartnersSection } from "~/projects/components/detail/PartnersSection";
import { type LoaderData } from "~/projects/components/detail/types";
import {
  buildLinkChips,
  pickOverviewTeam,
  type LinkChipKind,
} from "~/projects/lib/overview";

const ACTION = "text-sm font-medium text-os-accent-ink hover:underline touch:inline-flex touch:min-h-[40px] touch:items-center";
const CHIP =
  "inline-flex items-center gap-2 rounded-full border border-border px-3 py-1.5 text-sm text-foreground";

const CHIP_ICONS: Record<LinkChipKind, LucideIcon> = {
  deployment: Globe,
  slack: Slack,
  repo: Github,
  figma: Figma,
};

function SectionHead({ title, meta, action }: { title: string; meta?: string; action?: ReactNode }) {
  const { heading } = useOsChrome();
  return (
    <div className="flex items-baseline justify-between gap-3">
      <div className="flex items-baseline gap-3">
        <h2 className={heading}>{title}</h2>
        {meta && <span className="text-sm text-muted-foreground">{meta}</span>}
      </div>
      {action}
    </div>
  );
}

function About({
  project,
  canEdit,
  onAddLink,
}: {
  project: LoaderData["project"];
  canEdit: boolean;
  onAddLink: () => void;
}) {
  const [editing, setEditing] = useState(false);
  const chips = buildLinkChips(project);
  return (
    <section className="flex flex-col gap-4">
      <SectionHead
        title="About"
        action={
          canEdit && !editing ? (
            <button type="button" className={ACTION} onClick={() => setEditing(true)}>
              Edit
            </button>
          ) : undefined
        }
      />
      {editing ? (
        <Form
          method="post"
          className="os-form flex flex-col gap-3"
          onSubmit={() => setEditing(false)}
        >
          <input type="hidden" name="intent" value="description" />
          <TextArea
            name="description"
            rows={6}
            defaultValue={project.description ?? ""}
            placeholder="Add a short description (Markdown supported)"
            autoFocus
          />
          <div className="flex justify-end gap-2">
            <Button type="button" variant="ghost" onClick={() => setEditing(false)}>
              Cancel
            </Button>
            <Button type="submit">
              Save
            </Button>
          </div>
        </Form>
      ) : project.description ? (
        <div className="text-lg leading-relaxed text-foreground">
          <Markdown>{project.description}</Markdown>
        </div>
      ) : (
        <p className="text-sm text-muted-foreground">No description.</p>
      )}
      {(chips.length > 0 || canEdit) && (
        <ul className="flex flex-wrap gap-2" aria-label="Links">
          {chips.map((chip) => {
            const Icon = CHIP_ICONS[chip.kind];
            const body = (
              <>
                <Icon className="size-icon-sm text-muted-foreground" aria-hidden />
                {chip.label}
              </>
            );
            return (
              <li key={chip.key}>
                {chip.href ? (
                  <a
                    href={chip.href}
                    target="_blank"
                    rel="noreferrer"
                    className={`${CHIP} transition-colors hover:bg-muted/60`}
                  >
                    {body}
                  </a>
                ) : (
                  <span className={CHIP}>{body}</span>
                )}
              </li>
            );
          })}
          {canEdit && (
            <li>
              <button
                type="button"
                onClick={onAddLink}
                className={`${CHIP} border-dashed text-muted-foreground transition-colors hover:text-foreground`}
              >
                <Plus className="size-icon-sm" aria-hidden />
                Add link
              </button>
            </li>
          )}
        </ul>
      )}
    </section>
  );
}

type Team = LoaderData["teams"][number];

function MemberRow({ member }: { member: Team["members"][number] }) {
  return (
    <li className="flex items-center gap-3">
      <Avatar photoUrl={member.photoUrl} name={member.name} size="sm" />
      <div className="min-w-0">
        <div className="truncate text-sm font-semibold text-foreground">{member.name}</div>
        <div className="truncate text-xs text-muted-foreground">{member.domain}</div>
      </div>
      {member.level === "P3" && (
        <Pill dot="active" className="flex-shrink-0">
          Mentor
        </Pill>
      )}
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
    <section className="flex flex-col gap-4">
      <SectionHead
        title="People"
        meta={team ? `${team.code} · ${count} ${count === 1 ? "member" : "members"}` : undefined}
        action={
          past.length > 0 ? (
            <button type="button" className={ACTION} onClick={() => setShowPast((v) => !v)}>
              {showPast ? "Hide past terms" : "Past terms"}
            </button>
          ) : undefined
        }
      />
      {note && <p className="text-sm text-muted-foreground">{note}</p>}
      {(pi || (canChangePi && piTermId)) && (
        <div className="flex items-center gap-3 rounded-os-card bg-muted/40 px-4 py-3">
          {pi ? (
            <>
              <Avatar name={pi.name} size="sm" />
              <div className="min-w-0 flex-1">
                <div className="truncate text-sm font-semibold text-foreground">{pi.name}</div>
                <div className="text-xs text-muted-foreground">Principal investigator</div>
              </div>
            </>
          ) : (
            <div className="flex-1 text-sm text-muted-foreground">No principal investigator</div>
          )}
          {canChangePi && piTermId && (
            <button type="button" className={ACTION} onClick={() => onChangePi(piTermId)}>
              {pi ? "Change" : "Assign"}
            </button>
          )}
        </div>
      )}
      {team ? (
        <ul className="grid grid-cols-1 gap-x-8 gap-y-4 sm:grid-cols-2">
          {team.members.map((m) => (
            <MemberRow key={m.assignmentId} member={m} />
          ))}
        </ul>
      ) : (
        <p className="text-sm text-muted-foreground">No team assignments yet.</p>
      )}
      {showPast &&
        past.map((t) => (
          <div key={t.code} className="flex flex-col gap-3 border-t border-border pt-4">
            <div className="text-xs font-semibold text-muted-foreground">{t.code}</div>
            <ul className="grid grid-cols-1 gap-x-8 gap-y-4 sm:grid-cols-2">
              {t.members.map((m) => (
                <MemberRow key={m.assignmentId} member={m} />
              ))}
            </ul>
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
    earlier > 0 ? `${earlier} earlier ${earlier === 1 ? "term" : "terms"}` : null,
  ]
    .filter(Boolean)
    .join(" · ");
  return (
    <section className="flex flex-col gap-4 border-t border-border pt-6">
      <SectionHead
        title="For Core"
        action={
          <Link to={`/admin/insights/audit-log?targetId=${encodeURIComponent(projectId)}`} className={ACTION}>
            Activity log
          </Link>
        }
      />
      <div className="flex items-center justify-between gap-4 rounded-os-card bg-muted/40 px-4 py-3">
        <div className="min-w-0">
          <div className="text-sm font-semibold text-foreground">
            Payroll chart string{currentTerm ? ` · ${currentTerm.code}` : ""}
          </div>
          {detail && <div className="text-xs text-muted-foreground">{detail}</div>}
        </div>
        <div className="flex items-center gap-4">
          {current ? (
            <span className="font-mono text-sm text-foreground">{current.normalized}</span>
          ) : (
            <span className="text-sm text-muted-foreground">
              {currentTerm ? `None for ${currentTerm.code}` : "None"}
            </span>
          )}
          <button type="button" className={ACTION} onClick={onManage}>
            Manage
          </button>
        </div>
      </div>
    </section>
  );
}

function PartnerCard({
  project,
  overview,
  isCore,
}: {
  project: LoaderData["project"];
  overview: LoaderData["overview"];
  isCore: boolean;
}) {
  const tz = useUserTimeZone();
  const partners = project.partners.filter((p) => !p.endedAt);
  if (partners.length === 0) return null;
  const first = partners[0];
  const pageHref = isCore ? `/core/partners/orgs/${first.org.id}` : `/projects/${project.id}/partner-view`;
  return (
    <section className="flex flex-col gap-4">
      <SectionHead
        title="Partner"
        action={
          <Link to={pageHref} className={ACTION}>
            Partner page →
          </Link>
        }
      />
      {partners.map((p) => (
        <div key={p.id} className="flex items-center gap-3">
          <Avatar photoUrl={p.org.logoUrl} name={p.org.name} size="md" />
          <div className="min-w-0">
            <div className="truncate text-sm font-semibold text-foreground">{p.org.name}</div>
            {p.org.contacts[0] && (
              <div className="truncate text-xs text-muted-foreground">Contact: {p.org.contacts[0].name}</div>
            )}
          </div>
        </div>
      ))}
      {(overview.partnerCheckInAt || (isCore && overview.renewalDecisionDueAt)) && (
        <dl className="flex flex-col text-sm">
          {overview.partnerCheckInAt && (
            <div className="flex items-center justify-between border-t border-border py-2.5">
              <dt className="text-muted-foreground">Next check-in</dt>
              <dd className="text-foreground">{formatDay(overview.partnerCheckInAt, tz)}</dd>
            </div>
          )}
          {isCore && overview.renewalDecisionDueAt && (
            <div className="flex items-center justify-between border-t border-border py-2.5">
              <dt className="text-muted-foreground">Renewal</dt>
              <dd className="text-foreground">
                Decision due {formatDateShort(overview.renewalDecisionDueAt, tz)}
              </dd>
            </div>
          )}
        </dl>
      )}
    </section>
  );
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
  const options = [
    { value: "", label: "No principal investigator" },
    ...(pi && !coreMembers.some((m) => m.userId === pi.userId) ? [{ value: pi.userId, label: pi.name }] : []),
    ...coreMembers.map((m) => personOption({ id: m.userId, name: m.name, photoUrl: m.photoUrl })),
  ];
  return (
    <Modal open onClose={onClose} labelledBy="overview-pi-title" containerClassName={modalCardClass("small")}>
      <Form method="post" className="os-form" onSubmit={onClose}>
        <ModalHeader titleId="overview-pi-title" title={`Principal investigator for ${termCode}`} onClose={onClose} />
        <input type="hidden" name="intent" value="pi" />
        <input type="hidden" name="termId" value={termId} />
        <Select name="piUserId" ariaLabel="Principal investigator" defaultValue={pi?.userId ?? ""} options={options} />
        <ModalFooter onCancel={onClose}>
          <Button type="submit">
            Save
          </Button>
        </ModalFooter>
      </Form>
    </Modal>
  );
}

function AddLinkDialog({
  project,
  canEditIntegrations,
  onClose,
}: {
  project: LoaderData["project"];
  canEditIntegrations: boolean;
  onClose: () => void;
}) {
  return (
    <Modal open onClose={onClose} labelledBy="overview-links-title" containerClassName={modalCardClass("large")}>
      <Form method="post" className="os-form w-full" onSubmit={onClose}>
        <ModalHeader titleId="overview-links-title" title="Links and details" onClose={onClose} />
        <input type="hidden" name="intent" value="details" />
        <DetailsEditOs project={project} canEditFinance={false} canEditIntegrations={canEditIntegrations} />
        <ModalFooter onCancel={onClose}>
          <Button type="submit">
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
  const [addingLink, setAddingLink] = useState(false);
  const [piTermId, setPiTermId] = useState<string | null>(null);
  const [chartOpen, setChartOpen] = useState(false);
  const [showMore, setShowMore] = useState(false);
  const piTerm = piTermId ? plannedTerms.find((t) => t.id === piTermId) : undefined;
  const hasPartners = project.partners.length > 0;

  return (
    <div className="grid grid-cols-1 gap-10 lg:grid-cols-[minmax(0,1fr)_320px]">
      <div className="flex min-w-0 flex-col gap-10">
        <About project={project} canEdit={canEdit} onAddLink={() => setAddingLink(true)} />
        <ChallengeSection currentTerm={currentTerm} plannedTerms={plannedTerms} domainScopeGrid={domainScopeGrid} />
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
        <div className="flex flex-col gap-4 border-t border-border pt-6">
          <button
            type="button"
            onClick={() => setShowMore((v) => !v)}
            aria-expanded={showMore}
            className="flex items-center gap-1.5 self-start text-sm font-medium text-muted-foreground transition-colors hover:text-foreground touch:min-h-[40px]"
          >
            {showMore ? <ChevronDown className="size-icon" /> : <ChevronRight className="size-icon" />}
            Project details
          </button>
          {showMore && (
            <>
              <DetailsSegment project={project} canEdit={canEdit} canEditFinance={canEditFinance} />
              {(hasPartners || canManagePartners) && (
                <PartnersSection
                  partners={project.partners}
                  linkablePartnerOrgs={linkablePartnerOrgs}
                  canManage={canManagePartners}
                />
              )}
            </>
          )}
        </div>
      </div>

      <aside className="flex min-w-0 flex-col gap-8">
        <PartnerCard project={project} overview={overview} isCore={canEditFinance} />
        <InfraSummaryCard projectId={project.id} card={infra.card} setupErrors={infra.setupErrors} />
      </aside>

      {addingLink && (
        <AddLinkDialog project={project} canEditIntegrations={canEditFinance} onClose={() => setAddingLink(false)} />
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
