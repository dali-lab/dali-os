import { Link } from "react-router";
import { useOsChrome } from "~/components/os-chrome";
import { FileSignature, FileText, FolderKanban, ClipboardList } from "lucide-react";
import { Pill } from "~/components/ui/Pill";
import { PARTNER_STAGE_LABELS } from "../lib/partner-application";
import {
  STAGE_TONE,
  applicationByline,
  applicationStatusPhrase,
  type WaitingItem,
} from "../lib/partner-home";
import type { HomeApplication, HomeProjectCard } from "../lib/partner-home.server";

const WAITING_ICON = { sow: FileText, contract: FileSignature, survey: ClipboardList } as const;

export function SectionHeading({ children, aside }: { children: React.ReactNode; aside?: React.ReactNode }) {
  const chrome = useOsChrome();
  return (
    <div className="mb-3 flex items-center justify-between gap-3">
      <h2 className={chrome.sectionTitle}>{children}</h2>
      {aside}
    </div>
  );
}

export function WaitingOnYou({ items }: { items: WaitingItem[] }) {
  if (items.length === 0) return null;
  return (
    <section aria-labelledby="waiting-heading">
      <SectionHeading>
        <span id="waiting-heading">Waiting on you</span>
      </SectionHeading>
      <ul className="flex flex-col gap-2">
        {items.map((item) => {
          const Icon = WAITING_ICON[item.kind];
          return (
            <li key={item.key} className="flex items-center gap-4 rounded-os-card bg-os-card p-4 border border-os-container">
              <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-os-item bg-os-accent/15 text-os-accent">
                <Icon className="h-5 w-5" aria-hidden />
              </span>
              <div className="min-w-0 flex-1">
                <p className="truncate text-sm font-medium text-foreground">{item.title}</p>
                <p className="truncate text-xs text-os-grey">{item.detail}</p>
              </div>
              <Link to={item.href} className="shrink-0 text-sm font-medium text-os-accent hover:underline">
                {item.actionLabel}
              </Link>
            </li>
          );
        })}
      </ul>
    </section>
  );
}

export function ProjectCards({ projects }: { projects: HomeProjectCard[] }) {
  if (projects.length === 0) return null;
  return (
    <section>
      <SectionHeading>Your projects</SectionHeading>
      <div className="grid gap-3 sm:grid-cols-2">
        {projects.map((p) => (
          <Link
            key={p.id}
            to={`/partner/projects/${p.id}`}
            className="group flex flex-col gap-1.5 rounded-os-card bg-os-card p-4 transition-colors hover:bg-os-card-hover border border-os-container"
          >
            <div className="flex items-center justify-between gap-2">
              <span className="flex min-w-0 items-center gap-2 font-heading font-semibold text-foreground transition-colors group-hover:text-os-accent">
                {p.iconEmoji ? (
                  <span aria-hidden>{p.iconEmoji}</span>
                ) : (
                  <FolderKanban className="h-4 w-4 shrink-0 text-os-grey" aria-hidden />
                )}
                <span className="truncate">{p.name}</span>
              </span>
              {p.ended && <Pill size="sm">Wrapped up</Pill>}
            </div>
            {p.contextLine && <p className="text-sm text-os-grey">{p.contextLine}</p>}
            {p.nextLine && <p className="text-sm text-os-muted">{p.nextLine}</p>}
          </Link>
        ))}
      </div>
    </section>
  );
}

export function ApplicationRows({ applications }: { applications: HomeApplication[] }) {
  return (
    <ul className="flex flex-col gap-2">
      {applications.map((a) => (
        <li key={a.id}>
          <Link
            to={`/partner/applications/${a.id}`}
            className="flex items-center gap-4 rounded-os-card bg-os-card p-4 transition-colors hover:bg-os-card-hover border border-os-container"
          >
            <div className="min-w-0 flex-1">
              <p className="flex items-center gap-2 truncate text-sm font-medium text-foreground">
                {a.iconEmoji && <span aria-hidden>{a.iconEmoji}</span>}
                <span className="truncate">{a.title}</span>
              </p>
              <p className="truncate text-xs text-os-grey">
                {applicationByline({ submittedBy: a.submittedBy, createdAt: a.createdAt, termCodes: a.termCodes })}
              </p>
            </div>
            <span className="hidden shrink-0 text-sm text-os-grey sm:block">
              {applicationStatusPhrase({
                stage: a.stage,
                sowState: a.sowState,
                resultingProjectId: a.resultingProjectId,
                nextMeetingAt: a.nextMeetingAt,
              })}
            </span>
            <Pill size="sm" tone={STAGE_TONE[a.stage]}>
              {PARTNER_STAGE_LABELS[a.stage]}
            </Pill>
          </Link>
        </li>
      ))}
    </ul>
  );
}
