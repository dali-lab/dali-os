import { formatDateShort } from "~/lib/display";
import { NoResults } from "~/components/ui/empty-state/NoResults";
import { Notice } from "~/components/ui/Notice";
import { SectionHeading } from "~/components/SectionHeading";
import { PageRowControls } from "~/components/os-page";
import { PageBarMenuItems } from "~/components/shell/page-bar-slot";
import { SaveBar } from "~/components/ui/SaveBar";
import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { personOption } from "~/components/ui/PersonPicker";
import { useSaveError } from "~/hooks/useSaveError";
import { useSearchParamChoice, useSearchParamState } from "~/hooks/useSearchParamState";
import { useFetcher, useSearchParams } from "react-router";
import { Check, Copy, ListChecks, MessageSquareWarning, Pencil, Plus, Settings, Trash2, Undo2 } from "lucide-react";
import { FilterBar, choiceFilter, filterCountText } from "~/components/FilterBar";
import { EmptyState } from "~/components/ui/empty-state/EmptyState";
import { Drawer } from "~/components/ui/Drawer";
import { SidePanelContent } from "~/components/side-panel/SidePanelContent";
import { panelNav } from "~/components/side-panel/PanelFrame";
import { useRecordPanel } from "~/components/side-panel/use-side-panel";
import { Modal, ModalHeader, ModalCancel } from "~/components/Modal";
import { Checkbox } from "~/components/ui/Checkbox";
import { DateField } from "~/components/ui/DateField";
import { Combobox } from "~/components/ui/floating";
import { useDialog } from "~/components/ui/dialog";
import { useToast } from "~/components/ui/toast";
import { modalCardClass, useOsChrome } from "~/components/os-chrome";
import { Pill } from "~/components/ui/Pill";
import { cn } from "~/lib/cn";
import {
  LISTSERV_SETTINGS_PATH,
  STATUS_DOT,
  URGENCY_TEXT,
  bySendBy,
  daysAgo,
  formatDay,
  hasContent,
  sendByLabel,
  statusLabel,
  toPlainText,
  urgency,
  type ListservDraft,
  type ListservStatus,
} from "~/core/lib/listserv";
import type { ListservRow } from "~/core/lib/listserv.server";
import { AttachmentsField, EmailBody, EmailBodyEditor, SubmissionList, newBlockId } from "./parts";
import { TextInput } from "~/components/ui/TextInput";
import { TextArea } from "~/components/ui/TextArea";
import { Button, buttonClasses } from "~/components/ui/Button";

export type ListservData = {
  viewerId: string;
  isAdmin: boolean;
  isLead: boolean;
  lead: { id: string; name: string } | null;
  fromAddress: string;
  candidates: { id: string; name: string; photoUrl: string | null }[];
  submissions: ListservRow[];
  today: string;
};

type ActionData = { ok: true; done: string; count?: number; sentOn?: string } | { ok: false; error: string };
const STATUS_BY_PARAM = {
  submitted: "Submitted",
  changes: "ChangesRequested",
  ready: "Approved",
  sent: "Sent",
} as const satisfies Record<string, ListservStatus>;
type StatusParam = keyof typeof STATUS_BY_PARAM;
const STATUS_PARAMS = Object.keys(STATUS_BY_PARAM) as StatusParam[];

const LEAD_GROUPS: [ListservStatus, string][] = [
  ["Submitted", "To review"],
  ["ChangesRequested", "Waiting on the submitter"],
  ["Approved", "Ready to send"],
  ["Sent", "Sent"],
];
const MEMBER_GROUPS: [ListservStatus, string][] = [
  ["ChangesRequested", "Needs changes"],
  ["Submitted", "In review"],
  ["Approved", "Approved, going out soon"],
  ["Sent", "Sent"],
];

/** What needs someone first, each group by send-by date and sent mail newest first. A member's own come first. */
export function groupSubmissions<T extends Pick<ListservRow, "status" | "sendBy" | "sentOn"> & { submitter: { id: string } }>(
  rows: readonly T[],
  { isLead, viewerId }: { isLead: boolean; viewerId: string },
): { title: string; items: T[] }[] {
  const mine = (s: T) => Number(!isLead && s.submitter.id === viewerId);
  return (isLead ? LEAD_GROUPS : MEMBER_GROUPS)
    .map(([status, title]) => ({
      title,
      items: rows
        .filter((s) => s.status === status)
        .sort((a, b) => (status === "Sent" ? (b.sentOn ?? "").localeCompare(a.sentOn ?? "") : mine(b) - mine(a) || bySendBy(a, b))),
    }))
    .filter((g) => g.items.length > 0);
}

/** Runs one listserv action and toasts its outcome once. */
function useListservAction(onDone?: (d: Extract<ActionData, { ok: true }>) => void, { toastErrors = true } = {}) {
  const fetcher = useFetcher<ActionData>();
  const toast = useToast();
  const handled = useRef<ActionData | null>(null);
  useEffect(() => {
    const d = fetcher.data;
    if (fetcher.state !== "idle" || !d || handled.current === d) return;
    handled.current = d;
    if (d.ok) onDone?.(d);
    else if (toastErrors) toast.error(d.error);
  }, [fetcher.state, fetcher.data, toast, onDone, toastErrors]);
  const run = (fields: Record<string, string | string[]>) => {
    const body = new FormData();
    for (const [k, v] of Object.entries(fields)) {
      for (const one of Array.isArray(v) ? v : [v]) body.append(k, one);
    }
    fetcher.submit(body, { method: "post" });
  };
  const error = fetcher.data && !fetcher.data.ok ? fetcher.data.error : null;
  return { run, error, busy: fetcher.state !== "idle" };
}

export function ListservPage({ data }: { data: ListservData }) {
  const os = useOsChrome();
  const toast = useToast();
  const { isLead, viewerId, today } = data;
  const leadName = data.lead?.name ?? "The outreach lead";
  const [status, setStatus] = useSearchParamChoice<StatusParam | "">("view", STATUS_PARAMS, "");
  const [query, setQuery] = useSearchParamState("q", { debounceMs: 300 });
  const panel = useRecordPanel("submission");
  const [composer, setComposer] = useState<{ open: boolean; editing: ListservRow | null }>({ open: false, editing: null });
  const [markOpen, setMarkOpen] = useState(false);
  const [searchParams] = useSearchParams();
  const settingsOpen = data.isAdmin && searchParams.get("tab") === "settings";

  const queue = useMemo(() => data.submissions.filter((s) => s.status !== "Sent"), [data.submissions]);
  const sent = useMemo(() => data.submissions.filter((s) => s.status === "Sent" && s.sentOn), [data.submissions]);
  const ready = useMemo(() => queue.filter((s) => s.status === "Approved").sort(bySendBy), [queue]);
  const overdue = queue.filter((s) => s.sendBy && urgency(s.sendBy, today) === "overdue");
  const mine = queue.filter((s) => s.submitter.id === viewerId);
  const lastSentOn = sent.map((s) => s.sentOn!).sort().pop();
  const selected = data.submissions.find((s) => s.id === panel.id) ?? null;

  const q = query.trim().toLowerCase();
  const groups = useMemo(
    () =>
      groupSubmissions(
        data.submissions.filter(
          (s) =>
            (!status || s.status === STATUS_BY_PARAM[status]) &&
            (!q || s.subject.toLowerCase().includes(q) || s.submitter.name.toLowerCase().includes(q)),
        ),
        { isLead, viewerId },
      ),
    [data.submissions, status, q, isLead, viewerId],
  );
  const visible = groups.flatMap((g) => g.items);

  const marked = useListservAction((d) => {
    setMarkOpen(false);
    panel.close();
    const n = d.count ?? 0;
    toast.success(
      `${n} ${n === 1 ? "email" : "emails"} recorded as sent ${d.sentOn === today ? "today" : formatDay(d.sentOn!)}`,
    );
  });
  const withdrawn = useListservAction(() => {
    toast("Submission withdrawn");
    panel.close();
  });

  const menu = (
    <PageBarMenuItems
      items={[data.isAdmin && { group: "contents", key: "settings", label: "Listserv settings", icon: Settings, to: LISTSERV_SETTINGS_PATH }]}
    />
  );
  if (settingsOpen)
    return (
      <>
        {menu}
        <ListservSettings data={data} />
      </>
    );

  return (
    <div className="flex flex-col gap-6">
      {menu}
      <PageRowControls
        controls={[
          { key: "new", label: "Submit an email", icon: Plus, primary: true, onClick: () => setComposer({ open: true, editing: null }) },
        ]}
      />
      <FilterBar
        search={{ value: query, onChange: setQuery, placeholder: "Search by subject or person" }}
        columns={[
          choiceFilter({
            key: "status",
            label: "Status",
            icon: ListChecks,
            value: status || null,
            options: STATUS_PARAMS.map((value) => ({
              value,
              label: statusLabel(STATUS_BY_PARAM[value]),
              count: data.submissions.filter((s) => s.status === STATUS_BY_PARAM[value]).length,
            })),
            onChange: (next) => setStatus(next ?? ""),
          }),
        ]}
        count={filterCountText(visible.length, data.submissions.length, ["email", "emails"])}
      />

          <section className={cn(os.panel, "grid gap-6 p-6 md:grid-cols-[minmax(0,1.5fr)_minmax(0,1fr)] md:items-center")}>
            {isLead ? (
              <div>
                <p className="text-3xl font-semibold text-foreground">
                  {ready.length} {ready.length === 1 ? "email" : "emails"} ready to send
                </p>
                <p className="mt-1.5 max-w-xl text-sm text-muted-foreground">
                  Send them from {data.fromAddress} in Gmail (open one and use Copy email), then mark them as sent here
                  so submitters know they went out.
                </p>
                {overdue.length > 0 && (
                  <p className="mt-2 text-sm text-destructive">
                    {overdue.length} {overdue.length === 1 ? "email is" : "emails are"} past the send-by date.
                  </p>
                )}
              </div>
            ) : (
              <div>
                <p className="text-3xl font-semibold text-foreground">
                  {mine.length === 0
                    ? "Nothing of yours in progress"
                    : `${mine.length} of your ${mine.length === 1 ? "emails is" : "emails are"} in progress`}
                </p>
                <p className="mt-1.5 max-w-xl text-sm text-muted-foreground">
                  {data.lead
                    ? `${leadName} reviews submissions and sends approved ones from ${data.fromAddress}.`
                    : `No outreach lead is set yet. An admin reviews submissions and sends them from ${data.fromAddress}.`}
                </p>
              </div>
            )}
            <div className="flex flex-col gap-3 md:border-l md:border-border md:pl-6">
              <div className="text-sm">
                <p className="text-os-muted">Last sent</p>
                <p className="text-foreground">
                  {lastSentOn ? `${formatDay(lastSentOn)} · ${daysAgo(lastSentOn, today)}` : "Nothing yet"}
                </p>
              </div>
              {isLead && (
                <Button
                  variant={ready.length > 0 ? "primary" : "secondary"}
                  className="self-start"
                  disabled={ready.length === 0}
                  disabledReason={ready.length === 0 && "No emails are ready to send"}
                  onClick={() => setMarkOpen(true)}
                >
                  <Check className={os.actionIcon} /> Mark as sent
                </Button>
              )}
            </div>
          </section>

      {data.submissions.length === 0 ? (
        <EmptyState art="inbox-tray" title="No emails yet">
          Emails submitted for the listserv show up here.
        </EmptyState>
      ) : visible.length === 0 ? (
        <NoResults title="No emails match" onClear={() => {
              setQuery("");
              setStatus("");
            }}>
          Nothing fits the search and filter.
        </NoResults>
      ) : (
        groups.map((g) => (
          <section key={g.title} className="flex flex-col gap-3" aria-label={g.title}>
            <SectionHeading title={g.title} count={g.items.length} />
            <SubmissionList submissions={g.items} isLead={isLead} viewerId={viewerId} today={today} onOpen={panel.open} />
          </section>
        ))
      )}

      {selected && <SubmissionDetail
        key={selected.id}
        submission={selected}
        ids={visible.map((s) => s.id)}
        onOpen={panel.open}
        data={data}
        onClose={panel.close}
        onEdit={(s) => {
          panel.close();
          setComposer({ open: true, editing: s });
        }}
        onMarkSent={(id) => marked.run({ intent: "mark-sent", ids: [id], sentOn: today })}
        onWithdraw={(id) => withdrawn.run({ intent: "withdraw", id })}
        withdrawing={withdrawn.busy}
      />}

      <SubmissionComposer
        open={composer.open}
        editing={composer.editing}
        leadName={leadName}
        fromAddress={data.fromAddress}
        today={today}
        onClose={() => setComposer((c) => ({ ...c, open: false }))}
        onDone={(edited) => {
          setComposer({ open: false, editing: null });
          if (!edited) {
            setQuery("");
            setStatus("");
          }
          toast.success(edited ? "Submission updated" : `Submitted. ${leadName} will review it`);
        }}
      />

      <MarkSentModal
        open={markOpen}
        ready={ready}
        fromAddress={data.fromAddress}
        today={today}
        busy={marked.busy}
        onClose={() => setMarkOpen(false)}
        onConfirm={(ids, sentOn) => marked.run({ intent: "mark-sent", ids, sentOn })}
      />

    </div>
  );
}

function SubmissionDetail({
  submission: s,
  ids,
  onOpen,
  data,
  onClose,
  onEdit,
  onMarkSent,
  onWithdraw,
  withdrawing,
}: {
  submission: ListservRow;
  ids: string[];
  onOpen: (id: string) => void;
  data: ListservData;
  onClose: () => void;
  onEdit: (s: ListservRow) => void;
  onMarkSent: (id: string) => void;
  onWithdraw: (id: string) => void;
  withdrawing: boolean;
}) {
  const os = useOsChrome();
  const toast = useToast();
  const dialog = useDialog();
  const { isLead, today } = data;
  const [asking, setAsking] = useState(false);
  const [feedback, setFeedback] = useState("");
  const act = useListservAction((d) => {
    const messages: Record<string, string> = {
      approve: "Approved. It moved to Ready to send",
      unapprove: "Approval undone",
      "request-changes": `Feedback sent to ${s.submitter.name}`,
      "unmark-sent": "Moved back to Ready to send",
    };
    toast(messages[d.done] ?? "Done");
    setAsking(false);
    setFeedback("");
  });

  const isOwn = s.submitter.id === data.viewerId;
  const sent = s.status === "Sent";

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(toPlainText(s));
      toast.success("Email copied. Paste it into Gmail");
    } catch {
      toast.error("Couldn't copy. Select the text instead");
    }
  };

  const withdraw = async () => {
    const ok = await dialog.confirm({
      title: `Withdraw “${s.subject}”?`,
      description: "It's removed from the queue. You can submit it again later.",
      confirmLabel: "Withdraw",
      tone: "destructive",
    });
    if (ok) onWithdraw(s.id);
  };

  let footer: ReactNode = undefined;
  if (sent) {
    footer = isLead ? (
      <div className="flex justify-end">
        <button type="button" className={buttonClasses("secondary")} disabled={act.busy} onClick={() => act.run({ intent: "unmark-sent", id: s.id })}>
          <Undo2 className={os.actionIcon} /> Mark as not sent
        </button>
      </div>
    ) : undefined;
  } else if (asking) {
    footer = (
      <form
        className="flex flex-col gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          if (feedback.trim()) act.run({ intent: "request-changes", id: s.id, feedback: feedback.trim() });
        }}
      >
        <TextArea
          autoFocus
          value={feedback}
          onChange={(e) => setFeedback(e.target.value)}
          rows={3}
          placeholder={`What should ${s.submitter.name.split(" ")[0]} change?`}
          aria-label="Requested changes"
        />
        <div className="flex justify-end gap-2">
          <button type="button" className={buttonClasses("ghost")} onClick={() => setAsking(false)}>
            Cancel
          </button>
          <Button variant="primary" type="submit" disabled={!feedback.trim() || act.busy}>
            Send feedback
          </Button>
        </div>
      </form>
    );
  } else if (isLead || isOwn) {
    footer = (
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex gap-2">
          {isOwn && (
            <>
              <button type="button" className={buttonClasses("secondary")} onClick={() => onEdit(s)}>
                <Pencil className={os.actionIcon} /> Edit
              </button>
              <button type="button" className={buttonClasses("secondary")} disabled={act.busy || withdrawing} onClick={withdraw}>
                <Trash2 className={os.actionIcon} /> Withdraw
              </button>
            </>
          )}
        </div>
        {isLead && (
          <div className="flex gap-2">
            {s.status === "Approved" ? (
              <>
                <button type="button" className={buttonClasses("secondary")} disabled={act.busy} onClick={() => act.run({ intent: "unapprove", id: s.id })}>
                  Undo approval
                </button>
                <Button variant="primary" type="button" onClick={() => onMarkSent(s.id)}>
                  <Check className={os.actionIcon} /> Mark as sent
                </Button>
              </>
            ) : (
              <>
                {s.status !== "ChangesRequested" && (
                  <button type="button" className={buttonClasses("secondary")} onClick={() => setAsking(true)}>
                    <MessageSquareWarning className={os.actionIcon} /> Request changes
                  </button>
                )}
                <Button variant="primary" type="button" disabled={act.busy} onClick={() => act.run({ intent: "approve", id: s.id })}>
                  <Check className={os.actionIcon} /> Approve
                </Button>
              </>
            )}
          </div>
        )}
      </div>
    );
  }

  return (
    <SidePanelContent
      type="submission"
      id={s.id}
      title={s.subject}
      crumbs={[
        { id: "listserv", label: "Listserv", onSelect: onClose },
        { id: s.id, label: s.subject },
      ]}
      nav={panelNav(ids, s.id, onOpen)}
      isDirty={() => asking && feedback.trim() !== ""}
      onClose={onClose}
      footer={footer && <div className="border-t border-border px-2 py-4">{footer}</div>}
    >
        <div className="flex flex-col gap-6 px-2 py-3">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-3">
              <Pill dot={STATUS_DOT[s.status]}>{statusLabel(s.status)}</Pill>
              {sent && s.sentOn ? (
                <span className="text-sm text-muted-foreground">Sent {formatDay(s.sentOn)}</span>
              ) : (
                s.sendBy && (
                  <span className={cn("text-sm", URGENCY_TEXT[urgency(s.sendBy, today)])}>{sendByLabel(s.sendBy, today)}</span>
                )
              )}
            </div>
            {isLead && (
              <button type="button" className={buttonClasses("secondary")} onClick={copy}>
                <Copy className={os.actionIcon} /> Copy email
              </button>
            )}
          </div>

          {s.feedback && !sent && (
            <Notice tone="warning">
              <p className="font-semibold">Needs changes</p>
              <p className="mt-0.5 whitespace-pre-line">{s.feedback}</p>
            </Notice>
          )}

          <article className="overflow-hidden rounded-os-item border border-border bg-os-well">
            <dl className="flex flex-col gap-1.5 border-b border-border px-5 py-4 text-sm">
              <div className="flex gap-3">
                <dt className="w-14 shrink-0 text-os-muted">From</dt>
                <dd className="text-foreground">DALI Lab &lt;{data.fromAddress}&gt;</dd>
              </div>
              <div className="flex gap-3">
                <dt className="w-14 shrink-0 text-os-muted">Subject</dt>
                <dd className="font-semibold text-foreground">{s.subject}</dd>
              </div>
            </dl>
            <EmailBody content={s.content} attachments={s.attachments} />
          </article>

          <dl className="grid grid-cols-2 gap-4 text-sm">
            <div>
              <dt className="text-xs text-os-muted">Submitted by</dt>
              <dd className="text-foreground">{s.submitter.name}</dd>
            </div>
            <div>
              <dt className="text-xs text-os-muted">Submitted</dt>
              <dd className="text-foreground">
                {formatDateShort(s.submittedAt)}
              </dd>
            </div>
          </dl>

          {s.note && (
            <div className="rounded-os-item bg-os-well px-4 py-3 text-sm">
              <p className="text-xs text-os-muted">Note for the outreach lead</p>
              <p className="mt-0.5 whitespace-pre-line text-foreground">{s.note}</p>
            </div>
          )}
        </div>
    </SidePanelContent>
  );
}

const emptyDraft = (): ListservDraft => ({
  subject: "",
  content: [{ id: newBlockId(), type: "text", text: "" }],
  attachments: [],
  sendBy: "",
  note: "",
});

function SubmissionComposer({
  open,
  editing,
  leadName,
  fromAddress,
  today,
  onClose,
  onDone,
}: {
  open: boolean;
  editing: ListservRow | null;
  leadName: string;
  fromAddress: string;
  today: string;
  onClose: () => void;
  onDone: (edited: boolean) => void;
}) {
  const os = useOsChrome();
  const [draft, setDraft] = useState<ListservDraft>(emptyDraft);
  const [tried, setTried] = useState(false);
  const save = useListservAction(() => onDone(Boolean(editing)));

  useEffect(() => {
    if (!open) return;
    setTried(false);
    setDraft(
      editing
        ? {
            subject: editing.subject,
            content: editing.content,
            attachments: editing.attachments.map(({ key, name, size }) => ({ key, name, size })),
            sendBy: editing.sendBy ?? "",
            note: editing.note ?? "",
          }
        : emptyDraft(),
    );
  }, [open, editing]);

  const errors = {
    subject: !draft.subject.trim() ? "Add a subject line" : "",
    body: !hasContent(draft.content) ? "Write the email or add an image" : "",
  };

  const submit = () => {
    setTried(true);
    if (errors.subject || errors.body) return;
    save.run({ intent: editing ? "edit" : "submit", id: editing?.id ?? "", draft: JSON.stringify(draft) });
  };

  return (
    <Drawer
      open={open}
      onClose={onClose}
      title={editing ? "Edit submission" : "Submit to the listserv"}
      footer={
        <div className="flex items-center justify-between gap-3">
          <p className="text-xs text-os-muted">Sent from {fromAddress}</p>
          <div className="flex gap-2">
            <ModalCancel onCancel={onClose} />
            <Button variant="primary" type="button" disabled={save.busy} onClick={submit}>
              {editing?.status === "ChangesRequested" ? "Resubmit" : editing ? "Save changes" : "Submit for review"}
            </Button>
          </div>
        </div>
      }
    >
      <form
        className={cn(os.formClass, "flex min-h-0 flex-col gap-6 overflow-y-auto px-6 pb-6")}
        onSubmit={(e) => {
          e.preventDefault();
          submit();
        }}
      >
        {editing?.feedback && (
          <Notice tone="warning">
            <p className="font-semibold">{leadName} asked for changes</p>
            <p className="mt-0.5 whitespace-pre-line">{editing.feedback}</p>
          </Notice>
        )}
        {editing?.status === "Approved" && (
          <p className="text-sm text-muted-foreground">Saving sends it back to review, since it changed after approval.</p>
        )}

        <label className={os.fieldLabel}>
          Subject
          <TextInput
            value={draft.subject}
            onChange={(e) => setDraft({ ...draft, subject: e.target.value })}
            maxLength={300}
            placeholder="Include the what, when and where"
          />
          {tried && errors.subject && <span className="text-xs text-destructive">{errors.subject}</span>}
        </label>

        <div className="flex flex-col gap-1.5">
          <span className="text-sm text-muted-foreground">Email</span>
          <EmailBodyEditor
            blocks={draft.content}
            onChange={(content) => setDraft((d) => ({ ...d, content }))}
            invalid={tried && Boolean(errors.body)}
          />
          {tried && errors.body && <span className="text-xs text-destructive">{errors.body}</span>}
        </div>

        <AttachmentsField attachments={draft.attachments} onChange={(attachments) => setDraft((d) => ({ ...d, attachments }))} />

        <div className={os.fieldLabel}>
          Needs to go out by (optional)
          <div className="flex items-center gap-2">
            <DateField
              mode="date"
              value={draft.sendBy}
              min={today}
              onChange={(sendBy) => setDraft((d) => ({ ...d, sendBy }))}
              ariaLabel="Send by"
              className="sm:w-56"
              buttonClassName="w-full"
            />
            {draft.sendBy && (
              <button type="button" className={buttonClasses("secondary")} onClick={() => setDraft((d) => ({ ...d, sendBy: "" }))}>
                Clear
              </button>
            )}
          </div>
          <span className="text-xs text-os-muted">Add a date only if it's time-sensitive.</span>
        </div>

        <label className={os.fieldLabel}>
          Note for the outreach lead (optional)
          <TextArea
            value={draft.note}
            onChange={(e) => setDraft({ ...draft, note: e.target.value })}
            rows={2}
            maxLength={2000}
            placeholder="Timing, or who to ask about details"
          />
        </label>
      </form>
    </Drawer>
  );
}

const MARK_TITLE = "listserv-mark-sent-title";

function MarkSentModal({
  open,
  ready,
  fromAddress,
  today,
  busy,
  onClose,
  onConfirm,
}: {
  open: boolean;
  ready: ListservRow[];
  fromAddress: string;
  today: string;
  busy: boolean;
  onClose: () => void;
  onConfirm: (ids: string[], sentOn: string) => void;
}) {
  const os = useOsChrome();
  const [picked, setPicked] = useState<string[]>([]);
  const [sentOn, setSentOn] = useState(today);
  useEffect(() => {
    if (!open) return;
    setPicked(ready.map((s) => s.id));
    setSentOn(today);
  }, [open, ready, today]);
  const toggle = (id: string) => setPicked((p) => (p.includes(id) ? p.filter((x) => x !== id) : [...p, id]));

  return (
    <Modal open={open} onClose={onClose} labelledBy={MARK_TITLE} containerClassName={modalCardClass("medium")}>
      <ModalHeader titleId={MARK_TITLE} title="Mark emails as sent" onClose={onClose} />
      <div className="flex flex-col gap-5">
        <p className={os.bodyText}>
          Tick the emails you sent from <span className="text-foreground">{fromAddress}</span>. Submitters see they went
          out, and they move to Sent.
        </p>
        <ul className="flex flex-col divide-y divide-border rounded-os-item bg-os-well">
          {ready.map((s) => (
            <li key={s.id} className="px-4 py-3">
              <Checkbox
                tone="os"
                checked={picked.includes(s.id)}
                onChange={() => toggle(s.id)}
                className="w-full"
                label={
                  <span className="min-w-0">
                    <span className="block truncate text-sm font-semibold text-foreground">{s.subject}</span>
                    <span className="block text-xs text-os-muted">{s.submitter.name}</span>
                  </span>
                }
              />
            </li>
          ))}
        </ul>
        <div className={os.fieldLabel}>
          Sent on
          <DateField
            mode="date"
            value={sentOn}
            max={today}
            onChange={(v) => v && setSentOn(v)}
            ariaLabel="Sent on"
            className="sm:w-56"
            buttonClassName="w-full"
          />
        </div>
        <div className="flex justify-end gap-2">
          <ModalCancel onCancel={onClose} />
          <Button variant="primary" type="button"
            disabled={picked.length === 0 || busy}
            onClick={() => onConfirm(picked, sentOn)}>
            <Check className={os.actionIcon} /> Mark {picked.length} as sent
          </Button>
        </div>
      </div>
    </Modal>
  );
}

function ListservSettings({ data }: { data: ListservData }) {
  const os = useOsChrome();
  const toast = useToast();
  const savedLead = data.lead?.id ?? "";
  const [leadUserId, setLeadUserId] = useState(savedLead);
  const [fromAddress, setFromAddress] = useState(data.fromAddress);
  const save = useListservAction(() => toast.success("Listserv settings saved"), { toastErrors: false });
  const [saveError, clearError] = useSaveError(save.error, save.busy);
  return (
    <section
      aria-label="Listserv settings"
      className={cn("flex max-w-reading flex-col gap-4", os.formClass)}
    >
      <div className={cn("rounded-os-card border border-border bg-card", os.panelPad, "flex flex-col gap-5")}>
      <p className="text-sm text-muted-foreground">
        Who reviews submissions and where they go out from. Admins can always review too.
      </p>
      <div className={os.fieldLabel}>
        Outreach lead
        <Combobox
          value={leadUserId}
          ariaLabel="Outreach lead"
          placeholder="Pick a member"
          options={data.candidates.map(personOption)}
          onChange={setLeadUserId}
        />
      </div>
      <label className={os.fieldLabel}>
        Sends from
        <TextInput value={fromAddress} onChange={(e) => setFromAddress(e.target.value)} type="email" />
      </label>
      </div>
      <SaveBar
        dirty={leadUserId !== savedLead || fromAddress !== data.fromAddress}
        saving={save.busy}
        error={saveError}
        onDiscard={() => {
          clearError();
          setLeadUserId(savedLead);
          setFromAddress(data.fromAddress);
        }}
        onSave={() => save.run({ intent: "set-config", leadUserId, fromAddress })}
      />
    </section>
  );
}
