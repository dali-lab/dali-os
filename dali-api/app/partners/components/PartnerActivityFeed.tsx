import { useState, type ReactNode } from "react";
import { Form, Link } from "react-router";
import { cn } from "~/lib/cn";
import {
  Building2,
  Calendar,
  CalendarPlus,
  CalendarX,
  CheckCircle2,
  CircleDollarSign,
  ClipboardCheck,
  ClipboardList,
  FileCheck2,
  FileX2,
  FilePlus2,
  FileSignature,
  Link2,
  Mail,
  MessageSquarePlus,
  Plus,
  Receipt,
  UserMinus,
  UserPlus,
  ArrowRight,
  type LucideIcon,
} from "lucide-react";
import { buttonClasses } from "~/components/ui/Button";
import { LoadMore } from "~/components/ui/Pager";
import { fetchCursorPage, useLoadMore, type CursorPage } from "~/hooks/useLoadMore";
import { relativeTime } from "~/lib/relative-time";
import { PARTNER_STAGE_LABELS } from "../lib/partner-application";
import { TextArea } from "~/components/ui/TextArea";

export type PartnerActivity = {
  id: string;
  createdAt: string;
  applicationId: string | null;
  actorUserId: string | null;
  type: string;
  body: string | null;
  metadata: Record<string, unknown> | null;
};

const EMAIL_KIND_LABEL: Record<string, string> = {
  "meeting-invite": "meeting invite",
  "next-steps": "next-steps",
  "learn-more": "learn-more",
  accepted: "acceptance",
  rejected: "rejection",
  "application-received": "application received",
  "meeting-request-declined": "meeting request declined",
  "contract-sent": "contract",
  "sow-shared": "statement of work",
  "survey-invite": "survey",
};

function str(v: unknown): string | null {
  return typeof v === "string" && v.trim() ? v : null;
}
function num(v: unknown): number | null {
  return typeof v === "number" ? v : null;
}
function stageLabel(v: unknown): string {
  const s = str(v);
  return (s && PARTNER_STAGE_LABELS[s as never]) || s || "—";
}

type Rendered = { icon: LucideIcon; title: ReactNode; detail?: ReactNode };

function render(a: PartnerActivity): Rendered {
  const m = a.metadata ?? {};
  switch (a.type) {
    case "Created":
      return {
        icon: FilePlus2,
        title:
          str(m.source) === "Form"
            ? "Application submitted"
            : "Opportunity created",
      };
    case "StatusChanged": {
      const projectId = str(m.projectId);
      const reason = str(m.reason);
      return {
        icon: ArrowRight,
        title: (
          <>
            Moved to <strong>{stageLabel(m.to)}</strong>
            <span className="text-muted-foreground">
              {" "}
              from {stageLabel(m.from)}
            </span>
          </>
        ),
        detail: projectId ? (
          <Link
            to={`/projects/${projectId}`}
            className="text-os-accent hover:underline"
          >
            View the project →
          </Link>
        ) : reason ? (
          <span className="text-muted-foreground">“{reason}”</span>
        ) : undefined,
      };
    }
    case "Note":
      return {
        icon: MessageSquarePlus,
        title: "Note",
        detail: (
          <span className="whitespace-pre-wrap text-foreground">{a.body}</span>
        ),
      };
    case "EmailSent": {
      const kind = str(m.kind);
      const label = (kind && EMAIL_KIND_LABEL[kind]) || "an";
      const subject = str(m.subject);
      return {
        icon: Mail,
        title: `Sent ${label} email to the partner`,
        detail: subject ? <span className="text-muted-foreground">{subject}</span> : undefined,
      };
    }
    case "MeetingScheduled": {
      const at = str(m.scheduledAt);
      return {
        icon: Calendar,
        title: "Meeting scheduled",
        detail: at ? (
          <span className="text-muted-foreground">
            {new Date(at).toLocaleString("en-US", {
              dateStyle: "medium",
              timeStyle: "short",
            })}
          </span>
        ) : undefined,
      };
    }
    case "MeetingDebriefed": {
      const outcome = str(m.outcome);
      return {
        icon: ClipboardCheck,
        title: "Meeting debriefed",
        detail: outcome ? (
          <span className="text-muted-foreground">Outcome: {outcome}</span>
        ) : undefined,
      };
    }
    case "Evaluated": {
      const rating = num(m.interviewRating);
      return {
        icon: ClipboardList,
        title: "Evaluation saved",
        detail: rating ? (
          <span className="text-muted-foreground">Interview {rating}/5</span>
        ) : undefined,
      };
    }
    case "MeetingRequested":
      return { icon: CalendarPlus, title: "Partner requested a meeting" };
    case "MeetingRequestDeclined": {
      const note = str(m.note);
      return {
        icon: CalendarX,
        title: "Meeting request declined",
        detail: note ? (
          <span className="text-muted-foreground">“{note}”</span>
        ) : undefined,
      };
    }
    case "ContractSent":
      return { icon: FileSignature, title: "Contract sent to the partner" };
    case "ContractWithdrawn":
      return { icon: FileX2, title: "Contract withdrawn" };
    case "ContractSigned":
      return { icon: FileCheck2, title: "Contract signed" };
    case "InvoiceIssued": {
      const amount = num(m.amountCents);
      return {
        icon: Receipt,
        title: "Invoice issued",
        detail:
          amount != null ? (
            <span className="text-muted-foreground">
              ${(amount / 100).toLocaleString()}
            </span>
          ) : undefined,
      };
    }
    case "InvoicePaid":
      return { icon: CircleDollarSign, title: "Invoice paid" };
    case "ProjectLinked":
      return { icon: Link2, title: "Linked to a project" };
    case "ProjectEnded":
      return { icon: CheckCircle2, title: "Project ended" };
    case "SurveyReceived":
      return { icon: ClipboardCheck, title: "Post-project survey received" };
    case "OrgUpdated":
      return { icon: Building2, title: "Organization details updated" };
    case "MemberAdded":
      return { icon: UserPlus, title: "Member added" };
    case "MemberRemoved":
      return { icon: UserMinus, title: "Member removed" };
    default:
      return { icon: ArrowRight, title: a.type };
  }
}

function actorLabel(a: PartnerActivity, names: Record<string, string>): string {
  if (a.actorUserId) return names[a.actorUserId] ?? "A team member";
  // No actor = partner-originated (form submit) or a system event.
  return str((a.metadata ?? {}).source) === "Form" ? "Partner" : "System";
}

export type PartnerActivityScope = { orgId: string } | { contactId: string };

export function partnerActivityUrl(scope: PartnerActivityScope, cursor: string): string {
  const params = new URLSearchParams(scope);
  params.set("cursor", cursor);
  return `/api/partner-activity?${params}`;
}

export function PartnerActivityFeed({
  activities: firstPage,
  nextCursor = null,
  scope,
  actorNames: firstNames,
  canEdit,
  headerActions,
  flat = false,
}: {
  activities: PartnerActivity[];
  nextCursor?: string | null;
  scope?: PartnerActivityScope;
  actorNames: Record<string, string>;
  canEdit: boolean;
  /** Extra affordances for the pinned header (e.g. a "Log meeting" button). */
  headerActions?: ReactNode;
  /** Strip the card border and "Activity" header so the feed sits directly in
   *  a tab body that already supplies its own composer (the application
   *  modal's Activity tab). The full page can opt into this once it adopts
   *  the same layout. */
  flat?: boolean;
}) {
  const [composing, setComposing] = useState(false);
  const [note, setNote] = useState("");
  const [olderNames, setOlderNames] = useState<Record<string, string>>({});
  const { items: activities, pager } = useLoadMore<PartnerActivity>({
    items: firstPage,
    nextCursor,
    idOf: (a) => a.id,
    resetKey: JSON.stringify(scope),
    fetchPage: async (cursor) => {
      const page = await fetchCursorPage<PartnerActivity>(partnerActivityUrl(scope!, cursor));
      const names = (page as CursorPage<PartnerActivity> & { actorNames?: Record<string, string> }).actorNames;
      if (names) setOlderNames((prev) => ({ ...prev, ...names }));
      return page;
    },
  });
  const actorNames = { ...olderNames, ...firstNames };

  const list =
    activities.length === 0 ? (
      <p className={cn("text-center text-sm text-muted-foreground", flat ? "py-6" : "px-4 py-8")}>
        No activity yet.
      </p>
    ) : (
      <ul className="divide-y divide-border">
        {activities.map((a) => {
          const { icon: Icon, title, detail } = render(a);
          return (
            <li key={a.id} className={cn("flex gap-3", flat ? "py-3" : "px-4 py-3")}>
              <div className="mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-muted/50 text-muted-foreground">
                <Icon className="h-3.5 w-3.5" />
              </div>
              <div className="min-w-0 flex-1">
                <p className="text-sm text-foreground">{title}</p>
                {detail && <div className="mt-0.5 text-sm">{detail}</div>}
                <p className="mt-0.5 text-xs text-muted-foreground">
                  {actorLabel(a, actorNames)} · {relativeTime(a.createdAt)}
                </p>
              </div>
            </li>
          );
        })}
      </ul>
    );

  const listWithMore = (
    <>
      {list}
      <LoadMore {...pager} />
    </>
  );

  if (flat) return listWithMore;

  return (
    <section className="rounded-os-card bg-os-card border border-os-container">
      <header className="flex items-center justify-between gap-2 px-4 py-3 border-b border-border">
        <h2 className="text-sm font-semibold text-foreground">Activity</h2>
        {canEdit && (
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setComposing((v) => !v)}
              className={buttonClasses("ghost", "sm")}
            >
              <Plus className="w-3.5 h-3.5" /> Add note
            </button>
            {headerActions}
          </div>
        )}
      </header>

      {canEdit && composing && (
        <Form
          method="post"
          onSubmit={() => {
            setComposing(false);
            setNote("");
          }}
          className="flex flex-col gap-2 px-4 py-3 border-b border-border"
        >
          <input type="hidden" name="intent" value="note" />
          <TextArea
            size="sm"
            name="body"
            value={note}
            onChange={(e) => setNote(e.target.value)}
            autoFocus
            rows={3}
            placeholder="Add an internal note…"
          />
          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => {
                setComposing(false);
                setNote("");
              }}
              className={buttonClasses("ghost", "sm")}
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={!note.trim()}
              className={buttonClasses("primary", "sm")}
            >
              Add note
            </button>
          </div>
        </Form>
      )}

      {listWithMore}
    </section>
  );
}
