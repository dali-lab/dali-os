import { useState } from "react";
import { cn } from "~/lib/cn";
import { useOsChrome } from "~/components/os-chrome";
import { ChevronDown, ChevronRight } from "lucide-react";

export type PartnerEmailItem = {
  id: string;
  subject: string;
  body: string;
  sentAt: string;
  fromName: string | null;
};

const dateLabel = (iso: string) =>
  new Date(iso).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric", timeZone: "America/New_York" });

function replyHref(email: string, subject: string) {
  return `mailto:${email}?subject=${encodeURIComponent(`Re: ${subject}`)}`;
}

function EmailRow({
  item,
  replyTo,
  open,
  onToggle,
}: {
  item: PartnerEmailItem;
  replyTo: string | null;
  open: boolean;
  onToggle: () => void;
}) {
  const byline = [item.fromName, dateLabel(item.sentAt)].filter(Boolean).join(" · ");
  return (
    <li className="py-3">
      <button
        type="button"
        onClick={onToggle}
        aria-expanded={open}
        className="flex w-full items-center gap-2 text-left"
      >
        {open ? (
          <ChevronDown className="size-icon-sm shrink-0 text-muted-foreground" />
        ) : (
          <ChevronRight className="size-icon-sm shrink-0 text-muted-foreground" />
        )}
        <span className="min-w-0 flex-1 truncate text-sm font-medium text-foreground">{item.subject}</span>
        {!open && <span className="shrink-0 text-xs text-muted-foreground">{dateLabel(item.sentAt)}</span>}
      </button>
      {open && (
        <div className="mt-2 pl-[22px]">
          <div className="text-xs text-muted-foreground">{byline}</div>
          <p className="mt-2 whitespace-pre-wrap text-sm text-foreground">{item.body}</p>
          {replyTo && (
            <a
              href={replyHref(replyTo, item.subject)}
              className="mt-3 inline-block text-sm font-medium text-os-accent-ink hover:underline"
            >
              Reply by email
            </a>
          )}
        </div>
      )}
    </li>
  );
}

export function PartnerEmailsSection({ emails, replyTo }: { emails: PartnerEmailItem[]; replyTo: string | null }) {
  const chrome = useOsChrome();
  const [openIds, setOpenIds] = useState<Set<string>>(() => new Set(emails[0] ? [emails[0].id] : []));
  if (emails.length === 0) return null;
  const toggle = (id: string) =>
    setOpenIds((prev) => {
      const next = new Set(prev);
      if (!next.delete(id)) next.add(id);
      return next;
    });
  return (
    <section className="rounded-os-card bg-card p-5 border border-border">
      <h2 className={cn(chrome.sectionTitle, "mb-1")}>From the DALI team</h2>
      <ul className="divide-y divide-border">
        {emails.map((e) => (
          <EmailRow key={e.id} item={e} replyTo={replyTo} open={openIds.has(e.id)} onToggle={() => toggle(e.id)} />
        ))}
      </ul>
    </section>
  );
}
