import { useMemo, useState } from "react";
import { useSearchParamChoice } from "~/hooks/useSearchParamState";
import { useFetcher, useRevalidator, useSearchParams } from "react-router";
import { Clock, ExternalLink, Plus, Send, X } from "lucide-react";
import { PageTabRow } from "~/components/os-page";
import { LoadMore } from "~/components/ui/Pager";
import { fetchCursorPage, useLoadMore } from "~/hooks/useLoadMore";
import { Drawer } from "~/components/ui/Drawer";
import { Toggle } from "~/components/ui/Toggle";
import { DateField } from "~/components/ui/DateField";
import { ToggleChip } from "~/components/ui/ToggleChip";
import { IconButton } from "~/components/ui/IconButton";
import { Combobox } from "~/components/ui/floating";
import { PersonPicker } from "~/components/ui/PersonPicker";
import { useConfirmSubmit, useDialog } from "~/components/ui/dialog";
import { useToast } from "~/components/ui/toast";
import { useOsChrome } from "~/components/os-chrome";
import { DocEditor } from "~/components/doc";
import { Pill } from "~/components/ui/Pill";
import { orderGroupsForPicker } from "~/lib/group-kind";
import { cn } from "~/lib/cn";
import { TextInput } from "~/components/ui/TextInput";
import { Button, buttonClasses } from "~/components/ui/Button";

type Base = {
  id: string;
  title: string;
  body: string | null;
  author: string;
  audience: string;
  sendAt: string;
  dueAt: string | null;
  ccDartmouth: boolean;
  recipients: number;
};

export type AnnouncementsData = {
  members: { id: string; name: string; email: string | null }[];
  groups: { id: string; name: string; systemKey: string | null; memberCount: number }[];
  publishedForms: { id: string; name: string }[];
  scheduled: (Base & { lastError: string | null })[];
  sent: SentItem[];
  sentNextCursor: string | null;
  sentTotal: number;
};

export type SentItem = Base & { completed: number };

const VIEWS = ["scheduled", "sent"] as const;
type View = (typeof VIEWS)[number];

const WHEN: Intl.DateTimeFormatOptions = { weekday: "short", month: "short", day: "numeric", hour: "numeric", minute: "2-digit" };
const DAY: Intl.DateTimeFormatOptions = { month: "short", day: "numeric" };

function fmt(iso: string, opts: Intl.DateTimeFormatOptions) {
  return new Date(iso).toLocaleString("en-US", opts);
}

export function AnnouncementsPage({ data }: { data: AnnouncementsData }) {
  const os = useOsChrome();
  const [searchParams] = useSearchParams();
  // A deep link (the staffing boards' "Send to members") opens the composer
  // with the form and whole-lab audience already picked.
  const seedFormId = data.publishedForms.some((f) => f.id === searchParams.get("formId"))
    ? searchParams.get("formId")!
    : "";
  const [view, setView] = useSearchParamChoice<View>("view", VIEWS, "scheduled");
  const [composing, setComposing] = useState(Boolean(seedFormId));
  const { items: sent, pager: sentPager } = useLoadMore<SentItem>({
    items: data.sent,
    nextCursor: data.sentNextCursor,
    fetchPage: (cursor) => fetchCursorPage<SentItem>(`/api/announcements/sent?cursor=${encodeURIComponent(cursor)}`),
    idOf: (a) => a.id,
    total: data.sentTotal,
  });
  const visible = view === "scheduled" ? data.scheduled : sent;

  return (
    <div className="flex flex-col gap-5">
      <PageTabRow
        label="Announcement status"
        tabs={[
          { label: "Scheduled", icon: Clock, count: data.scheduled.length, active: view === "scheduled", onClick: () => setView("scheduled") },
          { label: "Sent", icon: Send, count: data.sentTotal, active: view === "sent", onClick: () => setView("sent") },
        ]}
        controls={[
          { key: "new", label: "New announcement", icon: Plus, primary: true, onClick: () => setComposing(true) },
        ]}
      />

      <p className={os.bodyText}>
        Announcements reach lab members in the app, by email and Slack DM, and land in their Tasks.
      </p>

      <ul className={os.panel}>
        {visible.map((a, i) => (
          <li
            key={a.id}
            className={cn(
              "grid gap-4 px-6 py-5 md:grid-cols-[minmax(0,1.6fr)_minmax(0,1fr)_auto] md:items-center",
              i > 0 && "border-t border-os-container",
            )}
          >
            <div className="min-w-0">
              <p className="font-semibold text-foreground">{a.title}</p>
              {a.body && <p className="mt-0.5 truncate text-sm text-os-grey">{a.body}</p>}
              <p className="mt-1.5 text-xs text-os-muted">
                {a.audience} · {a.author} ·{" "}
                {view === "scheduled" ? `Sends ${fmt(a.sendAt, WHEN)}` : `Sent ${fmt(a.sendAt, DAY)}`}
                {a.ccDartmouth && " · CC Dartmouth email"}
              </p>
              {"lastError" in a && a.lastError && (
                <p className="mt-1 text-xs text-destructive">Didn't send: {a.lastError}</p>
              )}
            </div>
            {"completed" in a ? (
              <Completion done={a.completed} total={a.recipients} due={a.dueAt} title={a.title} />
            ) : (
              <div className="text-sm text-os-grey">
                {a.recipients} recipients
                {a.dueAt && <span className="text-os-muted"> · due {fmt(a.dueAt, DAY)}</span>}
              </div>
            )}
            <div className="flex justify-start md:justify-end">
              {"completed" in a ? (
                <Pill dot={a.recipients > 0 && a.completed === a.recipients ? "success" : "neutral"}>
                  {a.recipients ? Math.round((a.completed / a.recipients) * 100) : 0}%
                </Pill>
              ) : (
                !a.lastError && <CancelScheduled id={a.id} />
              )}
            </div>
          </li>
        ))}
        {visible.length === 0 && (
          <li className="px-6 py-14 text-center text-sm text-os-muted">Nothing {view} yet.</li>
        )}
      </ul>
      {view === "sent" && <LoadMore {...sentPager} />}

      <Composer
        open={composing}
        onClose={() => setComposing(false)}
        onDone={(scheduled) => {
          setComposing(false);
          setView(scheduled ? "scheduled" : "sent");
        }}
        data={data}
        seedFormId={seedFormId}
        seedAllMembers={searchParams.get("audience") === "all"}
      />
    </div>
  );
}

function Completion({ done, total, due, title }: { done: number; total: number; due: string | null; title: string }) {
  const pct = total ? Math.min(100, (done / total) * 100) : 0;
  return (
    <div className="flex flex-col gap-1.5">
      <div className="flex justify-between text-sm">
        <span className="text-os-grey">{due ? `Done · due ${fmt(due, DAY)}` : "Seen"}</span>
        <span className="tabular-nums text-foreground">
          {done}/{total}
        </span>
      </div>
      <div
        role="meter"
        aria-label={`${title} completion`}
        aria-valuemin={0}
        aria-valuemax={total}
        aria-valuenow={done}
        className="h-1.5 overflow-hidden rounded-full bg-os-container"
      >
        <div className="h-full rounded-full bg-os-accent" style={{ width: `${pct}%` }} />
      </div>
    </div>
  );
}

export function AttachFormField({
  forms,
  formId,
  onChange,
  labelClassName,
}: {
  forms: { id: string; name: string }[];
  formId: string;
  onChange: (formId: string) => void;
  labelClassName?: string;
}) {
  return (
    <div className={labelClassName}>
      Attach a form (optional)
      <div className="flex items-center gap-2">
        <div className="min-w-0 flex-1">
          <Combobox
            value={formId}
            ariaLabel="Attached form"
            placeholder={forms.length ? "Search forms" : "No published forms yet"}
            disabled={forms.length === 0}
            emptyLabel="No forms match"
            options={forms.map((f) => ({ value: f.id, label: f.name }))}
            onChange={onChange}
          />
        </div>
        {formId && <IconButton label="Remove form" icon={X} onClick={() => onChange("")} />}
      </div>
      <span className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-os-muted">
        It shows up in their Tasks until they fill it in.
        {formId && (
          <a
            href={`/forms/edit/${formId}`}
            target="_blank"
            rel="noreferrer"
            className="inline-flex items-center gap-1 font-medium text-os-accent hover:underline"
          >
            <ExternalLink className="h-3.5 w-3.5" />
            Open form
          </a>
        )}
      </span>
    </div>
  );
}

function CancelScheduled({ id }: { id: string }) {
  const fetcher = useFetcher();
  const os = useOsChrome();
  const confirmSubmit = useConfirmSubmit();
  return (
    <fetcher.Form
      method="post"
      onSubmit={confirmSubmit({
        title: "Cancel this scheduled announcement?",
        description: "It won't send. You'd need to write and schedule it again.",
        confirmLabel: "Cancel announcement",
        cancelLabel: "Keep it scheduled",
        tone: "destructive",
      })}
    >
      <input type="hidden" name="intent" value="cancel-scheduled" />
      <input type="hidden" name="id" value={id} />
      <button type="submit" disabled={fetcher.state !== "idle"} className={buttonClasses("secondary")}>
        Cancel send
      </button>
    </fetcher.Form>
  );
}

export function Composer({
  open,
  onClose,
  onDone,
  data,
  seedFormId,
  seedAllMembers,
}: {
  open: boolean;
  onClose: () => void;
  onDone: (scheduled: boolean) => void;
  data: AnnouncementsData;
  seedFormId: string;
  seedAllMembers: boolean;
}) {
  const os = useOsChrome();
  const toast = useToast();
  const dialog = useDialog();
  const revalidator = useRevalidator();

  const [title, setTitle] = useState("");
  const [bodyBlocks, setBodyBlocks] = useState<unknown>(null);
  const [editorKey, setEditorKey] = useState(0);
  const [allMembers, setAllMembers] = useState(seedAllMembers);
  const [groupIds, setGroupIds] = useState<string[]>([]);
  const [userIds, setUserIds] = useState<string[]>([]);
  const [formId, setFormId] = useState(seedFormId);
  const [dueAt, setDueAt] = useState("");
  const [sendLater, setSendLater] = useState(false);
  const [sendAt, setSendAt] = useState("");
  const [ccDartmouth, setCcDartmouth] = useState(false);
  const [tried, setTried] = useState(false);
  const [sending, setSending] = useState(false);

  const orderedGroups = useMemo(() => orderGroupsForPicker(data.groups, groupIds), [data.groups, groupIds]);
  const groupName = (id: string) => data.groups.find((g) => g.id === id)?.name ?? "Group";
  const memberName = (id: string) => data.members.find((m) => m.id === id)?.name ?? "Member";

  const hasAudience = allMembers || groupIds.length > 0 || userIds.length > 0;
  const errors = {
    title: !title.trim() ? "Add a title" : "",
    audience: !hasAudience ? "Pick who it goes to" : "",
    sendAt: sendLater && (!sendAt || new Date(sendAt) <= new Date()) ? "Pick a time in the future" : "",
  };

  const reset = () => {
    setTitle("");
    setBodyBlocks(null);
    setEditorKey((k) => k + 1);
    setAllMembers(false);
    setGroupIds([]);
    setUserIds([]);
    setFormId("");
    setDueAt("");
    setSendLater(false);
    setSendAt("");
    setCcDartmouth(false);
    setTried(false);
  };

  const close = () => {
    setBodyBlocks(null);
    setEditorKey((k) => k + 1);
    onClose();
  };

  async function send() {
    setTried(true);
    if (errors.title || errors.audience || errors.sendAt) return;
    const who = allMembers
      ? `the whole lab (${data.members.length})`
      : [
          groupIds.length > 0 && `${groupIds.length} ${groupIds.length === 1 ? "group" : "groups"}`,
          userIds.length > 0 && `${userIds.length} ${userIds.length === 1 ? "person" : "people"}`,
        ]
          .filter(Boolean)
          .join(" and ");
    const ok = await dialog.confirm({
      title: sendLater ? `Schedule for ${who}?` : `Send to ${who}?`,
      description: sendLater
        ? "It goes out in the app, by email and Slack DM at the time you picked."
        : "It goes out now in the app, by email and Slack DM. You can't take it back.",
      confirmLabel: sendLater ? "Schedule" : "Send now",
    });
    if (!ok) return;

    setSending(true);
    try {
      const payload: Record<string, unknown> = {
        title: title.trim(),
        kind: "SystemAnnouncement",
        isTodo: true,
        allMembers,
        groupIds,
        userIds,
      };
      if (Array.isArray(bodyBlocks) && bodyBlocks.length > 0) payload.bodyBlocks = bodyBlocks;
      if (dueAt) payload.dueAt = new Date(dueAt).toISOString();
      if (formId) payload.formId = formId;
      if (sendLater) payload.sendAt = new Date(sendAt).toISOString();
      if (ccDartmouth) payload.ccDartmouth = true;
      const res = await fetch("/api/notifications/send", {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const out = (await res.json().catch(() => ({}))) as { error?: string; count?: number; scheduled?: boolean };
      if (!res.ok) {
        toast.error(out.error ?? `Couldn't send (${res.status})`);
        return;
      }
      toast.success(out.scheduled ? "Announcement scheduled" : `Sent to ${out.count ?? 0} people`);
      reset();
      revalidator.revalidate();
      onDone(Boolean(out.scheduled));
    } catch {
      toast.error("Network error. Try again.");
    } finally {
      setSending(false);
    }
  }

  return (
    <Drawer
      open={open}
      onClose={close}
      title="New announcement"
      footer={
        <div className="flex justify-end gap-2">
          <button type="button" className={buttonClasses("secondary")} onClick={close}>
            Cancel
          </button>
          <Button variant="primary" type="button" onClick={send} disabled={sending}>
            {sending ? "Sending…" : sendLater ? "Schedule" : "Send now"}
          </Button>
        </div>
      }
    >
      <div className={cn(os.formClass, "flex min-h-0 flex-col gap-6 overflow-y-auto px-6 pb-6")}>
        <label className={os.fieldLabel}>
          Title
          <TextInput
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            maxLength={200}
            placeholder="What do people need to do?"
          />
          {tried && errors.title && <span className="text-xs text-destructive">{errors.title}</span>}
        </label>

        <div className={os.fieldLabel}>
          Message
          <DocEditor
            key={editorKey}
            features="field"
            density="compact"
            editable
            onChange={setBodyBlocks}
            placeholder="Select text to format it or add a link"
            className="min-h-[8rem] rounded-[10px] border border-os-container bg-os-raised px-1 py-1.5 text-sm text-foreground focus-within:border-os-accent"
          />
          <span className="text-xs text-os-muted">Formatting and links carry through to the email.</span>
        </div>

        <fieldset className="flex flex-col gap-3">
          <legend className="mb-2 text-sm text-os-grey">Send to</legend>
          <div className="flex flex-wrap gap-2">
            <ToggleChip on={allMembers} onToggle={() => setAllMembers((v) => !v)}>
              Whole lab · {data.members.length}
            </ToggleChip>
            {groupIds.map((id) => (
              <ToggleChip key={id} on onToggle={() => setGroupIds((g) => g.filter((x) => x !== id))}>
                {groupName(id)}
              </ToggleChip>
            ))}
            {userIds.map((id) => (
              <ToggleChip key={id} on onToggle={() => setUserIds((u) => u.filter((x) => x !== id))}>
                {memberName(id)}
              </ToggleChip>
            ))}
          </div>
          {!allMembers && (
            <div className="grid gap-2 sm:grid-cols-2">
              <Combobox
                value=""
                ariaLabel="Add a group"
                placeholder="Add a group"
                options={orderedGroups
                  .filter((g) => !groupIds.includes(g.id))
                  .map((g) => ({ value: g.id, label: g.name, description: `${g.memberCount} members` }))}
                onChange={(id) => id && setGroupIds((g) => [...g, id])}
              />
              <PersonPicker
                value={null}
                ariaLabel="Add a person"
                placeholder="Add a person"
                people={data.members
                  .filter((m) => !userIds.includes(m.id))
                  .map((m) => ({ id: m.id, name: m.name, secondary: m.email }))}
                onChange={(id) => id && setUserIds((u) => [...u, id])}
              />
            </div>
          )}
          {tried && errors.audience && <span className="text-xs text-destructive">{errors.audience}</span>}
        </fieldset>

        <AttachFormField
          forms={data.publishedForms}
          formId={formId}
          onChange={setFormId}
          labelClassName={os.fieldLabel}
        />

        <label className={os.fieldLabel}>
          Due date (optional)
          <DateField mode="datetime-local" value={dueAt} onChange={setDueAt} ariaLabel="Due date" className="sm:w-64" buttonClassName={os.formTrigger} />
        </label>

        <div className="flex flex-col gap-3 rounded-os-item bg-os-raised p-4 border border-os-container">
          <div className="flex items-center justify-between gap-4">
            <span className="text-sm text-foreground">Schedule for later</span>
            <Toggle tone="os" checked={sendLater} onChange={(e) => setSendLater(e.target.checked)} aria-label="Schedule for later" />
          </div>
          {sendLater && (
            <>
              <DateField mode="datetime-local" value={sendAt} onChange={setSendAt} ariaLabel="Send at" buttonClassName={os.formTrigger} />
              {tried && errors.sendAt && <span className="text-xs text-destructive">{errors.sendAt}</span>}
            </>
          )}
          <div className="flex items-center justify-between gap-4">
            <span className="text-sm text-foreground">Also CC their Dartmouth email</span>
            <Toggle tone="os" checked={ccDartmouth} onChange={(e) => setCcDartmouth(e.target.checked)} aria-label="CC Dartmouth email" />
          </div>
        </div>
      </div>
    </Drawer>
  );
}
