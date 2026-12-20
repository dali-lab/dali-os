import type { ReactNode } from "react";
import { Link } from "react-router";
import {
  Award,
  Check,
  ClipboardPen,
  FileCheck,
  FileSignature,
  GraduationCap,
  Handshake,
  Mail,
  Monitor,
  Receipt,
  Shield,
  UserRound,
  Wallet,
  type LucideIcon,
} from "lucide-react";
import { useOsChrome } from "~/components/os-chrome";
import { buttonClasses } from "~/components/ui/Button";
import { Pill, type PillTone } from "~/components/ui/Pill";
import { cn } from "~/lib/cn";
import type { AnytimeTile, Paperwork, PaperworkStatus, SetupItem, TermRow, WaitingItem } from "../lib/paperwork";

const WAITING_ICONS: Record<WaitingItem["kind"], LucideIcon> = { expense: Receipt, signature: FileSignature };
const TERM_ICONS: Record<TermRow["kind"], LucideIcon> = { form: ClipboardPen, classes: GraduationCap, application: Shield };
const TILE_ICONS: Record<AnytimeTile["id"], LucideIcon> = {
  expense: Receipt,
  refer: Handshake,
  certificates: Award,
  signed: FileCheck,
};
const SETUP_ICONS: Record<SetupItem["id"], LucideIcon> = {
  wallet: Wallet,
  "graduation-email": Mail,
  onboarding: UserRound,
  desktop: Monitor,
};
const STATUS: Record<PaperworkStatus, { label: string; tone: PillTone }> = {
  todo: { label: "To do", tone: "warning" },
  open: { label: "Open", tone: "accent" },
  done: { label: "Done", tone: "success" },
};

function Section({ title, meta, children }: { title: string; meta?: string; children: ReactNode }) {
  const { sectionShell, sectionTitle } = useOsChrome();
  return (
    <section className={sectionShell} aria-label={title}>
      <div className="flex flex-wrap items-baseline gap-x-2 gap-y-1">
        <h2 className={sectionTitle}>{title}</h2>
        {meta && <span className="text-sm text-os-muted">{meta}</span>}
      </div>
      {children}
    </section>
  );
}

function Waiting({ items }: { items: WaitingItem[] }) {
  const { panel } = useOsChrome();
  return (
    <Section title="Waiting on you">
      <ul className="flex flex-col gap-2">
        {items.map((item, i) => {
          const Icon = WAITING_ICONS[item.kind];
          return (
            <li key={item.id} className={cn(panel, "flex items-center gap-4 p-4")}>
              <Icon className="h-5 w-5 shrink-0 text-os-grey" aria-hidden />
              <div className="flex min-w-0 flex-1 flex-col">
                <span className="[overflow-wrap:anywhere] text-sm font-semibold text-foreground">{item.title}</span>
                <span className="text-sm text-os-grey">{item.detail}</span>
              </div>
              <Link to={item.action.href} aria-label={`${item.action.label} ${item.title}`} className={buttonClasses(i === 0 ? "primary" : "secondary", "sm")}>
                {item.action.label}
              </Link>
            </li>
          );
        })}
      </ul>
    </Section>
  );
}

function ThisTerm({ heading, label, rows }: { heading: Paperwork["termHeading"]; label: string | null; rows: TermRow[] }) {
  const { panel } = useOsChrome();
  const done = rows.filter((r) => r.status === "done").length;
  const meta = [label, rows.length ? `${done} of ${rows.length} done` : null].filter(Boolean).join(" · ");
  return (
    <Section title={heading} meta={meta || undefined}>
      {rows.length === 0 ? (
        <div className="rounded-os-card border border-dashed border-os-container-hi p-5">
          <p className="text-sm font-semibold text-foreground">Nothing open for {heading.toLowerCase()} yet</p>
          <p className="text-sm text-os-grey">Staffing forms and applications appear here once Core opens them.</p>
        </div>
      ) : (
        <ul className={cn(panel, "divide-y divide-os-well")}>
          {rows.map((row) => {
            const Icon = TERM_ICONS[row.kind];
            const status = STATUS[row.status];
            return (
              <li key={row.id} className="flex flex-wrap items-center gap-x-4 gap-y-1 px-4 py-3 @2xl:flex-nowrap">
                <Icon className="h-4 w-4 shrink-0 text-os-grey" aria-hidden />
                <span className="min-w-0 flex-1 basis-[calc(100%-2rem)] [overflow-wrap:anywhere] text-sm font-semibold text-foreground @2xl:basis-auto">{row.title}</span>
                <span className="hidden w-44 shrink-0 text-sm text-os-grey @2xl:block">{row.detail}</span>
                <span className="ml-8 shrink-0 @2xl:ml-0 @2xl:w-24">
                  <Pill size="sm" dot={status.tone}>
                    {status.label}
                  </Pill>
                </span>
                <Link
                  to={row.action.href}
                  aria-label={`${row.action.label} ${row.title}`}
                  className={cn(
                    "ml-auto shrink-0 text-right text-sm font-semibold hover:underline @2xl:ml-0 @2xl:w-24",
                    row.status === "done" ? "text-os-grey" : "text-os-accent",
                  )}
                >
                  {row.action.label}
                </Link>
              </li>
            );
          })}
        </ul>
      )}
    </Section>
  );
}

function Anytime({ tiles }: { tiles: AnytimeTile[] }) {
  const { panel } = useOsChrome();
  return (
    <Section title="Anytime">
      <ul className="grid gap-3 @lg:grid-cols-2 @3xl:grid-cols-3">
        {tiles.map((tile) => {
          const Icon = TILE_ICONS[tile.id];
          return (
            <li key={tile.id}>
              <Link to={tile.href} className={cn(panel, "flex h-full flex-col gap-2 p-4 transition-colors hover:bg-os-card-hover")}>
                <Icon className="h-5 w-5 text-foreground" aria-hidden />
                <span className="text-sm font-semibold text-foreground">{tile.title}</span>
                <span className="text-sm text-os-grey">{tile.detail}</span>
              </Link>
            </li>
          );
        })}
      </ul>
    </Section>
  );
}

function SetUpOnce({ items }: { items: SetupItem[] }) {
  const { panel } = useOsChrome();
  const done = items.filter((i) => i.done).length;
  return (
    <Section title="Set up once" meta={`${done} of ${items.length} done`}>
      <ul className="grid gap-3 @2xl:grid-cols-2">
        {items.map((item) => {
          const Icon = SETUP_ICONS[item.id];
          return (
            <li
              key={item.id}
              className={cn(
                "flex items-center gap-3 rounded-os-card p-4",
                item.done ? panel : "border border-os-container",
              )}
            >
              {item.done ? (
                <Check className="h-5 w-5 shrink-0 text-os-green" aria-label="Done" />
              ) : (
                <Icon className="h-5 w-5 shrink-0 text-os-grey" aria-hidden />
              )}
              <div className="flex min-w-0 flex-1 flex-col">
                <span className={cn("text-sm font-semibold", item.done ? "text-os-grey" : "text-foreground")}>{item.title}</span>
                {!item.done && <span className="text-sm text-os-grey">{item.detail}</span>}
              </div>
              {!item.done && (
                <Link to={item.action.href} aria-label={`${item.action.label} ${item.title}`} className="text-sm font-semibold text-os-accent hover:underline">
                  {item.action.label}
                </Link>
              )}
            </li>
          );
        })}
      </ul>
    </Section>
  );
}

export function PaperworkPage({ data }: { data: Paperwork }) {
  return (
    <div className="@container flex max-w-4xl flex-col gap-6">
      <h1 className="sr-only">Paperwork</h1>
      {data.waiting.length > 0 && <Waiting items={data.waiting} />}
      <ThisTerm heading={data.termHeading} label={data.termLabel} rows={data.term} />
      {data.anytime.length > 0 && <Anytime tiles={data.anytime} />}
      {data.setup.length > 0 && <SetUpOnce items={data.setup} />}
    </div>
  );
}
