import { formatDateShort, formatDateTime } from "~/lib/display";
import { browserZone, zoneLabel } from "~/lib/timezone";
import { useUserTimeZone } from "~/hooks/useUserTimeZone";
import { quoted } from "~/lib/confirm-copy";
import { NoResults } from "~/components/ui/empty-state/NoResults";
import { PageRowControls } from "~/components/os-page";
import { useEffect, useMemo, useState } from "react";
import { useSearchParamChoice, useSearchParamState } from "~/hooks/useSearchParamState";
import { useFetcher, useRevalidator, useSearchParams, type FetcherWithComponents } from "react-router";
import { ExternalLink, ListChecks, Plus, X } from "lucide-react";
import { FilterBar, choiceFilter, filterCountText } from "~/components/FilterBar";
import { EmptyState } from "~/components/ui/empty-state/EmptyState";
import type { AnnouncementStatus } from "~/core/lib/announcements-sent.server";
import type { StatusMeaning } from "~/lib/status-meaning";
import { ProgressBar } from "~/components/ui/ProgressBar";
import { LoadMore } from "~/components/ui/Pager";
import { fetchCursorPage, useLoadMore } from "~/hooks/useLoadMore";
import { ModalCancel } from "~/components/Modal";
import { Drawer } from "~/components/ui/Drawer";
import { Toggle } from "~/components/ui/Toggle";
import { DateField } from "~/components/ui/DateField";
import { ToggleChip } from "~/components/ui/ToggleChip";
import { IconButton } from "~/components/ui/IconButton";
import { Combobox, InfoTip } from "~/components/ui/floating";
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

export type AnnouncementItem = {
  id: string;
  title: string;
  body: string | null;
  status: AnnouncementStatus;
  lastError: string | null;
  author: string;
  audience: string;
  sendAt: string;
  dueAt: string | null;
  ccDartmouth: boolean;
  recipients: number;
  completed: number;
};

export type AnnouncementsData = {
  members: { id: string; name: string; email: string | null; photoUrl: string | null }[];
  groups: { id: string; name: string; systemKey: string | null; memberCount: number }[];
  publishedForms: { id: string; name: string }[];
  pending: AnnouncementItem[];
  sent: AnnouncementItem[];
  sentNextCursor: string | null;
  /** Announcements that match the search and filter, and all of them. */
  matching: number;
  total: number;
};

const STATUS: Record<AnnouncementStatus, { label: string; dot: StatusMeaning }> = {
  scheduled: { label: "Scheduled", dot: "queued" },
  sent: { label: "Sent", dot: "done" },
  failed: { label: "Failed", dot: "stopped" },
};
const STATUSES = Object.keys(STATUS) as AnnouncementStatus[];

export function AnnouncementsPage({ data }: { data: AnnouncementsData }) {
  const os = useOsChrome();
  const tz = useUserTimeZone();
  const [searchParams] = useSearchParams();
  // A deep link (the staffing boards' "Send to members") opens the composer
  // with the form and whole-lab audience already picked.
  const seedFormId = data.publishedForms.some((f) => f.id === searchParams.get("formId"))
    ? searchParams.get("formId")!
    : "";
  const [status, setStatus] = useSearchParamChoice<AnnouncementStatus | "">("view", STATUSES, "");
  const [query, setQuery] = useSearchParamState("q", { debounceMs: 300 });
  const [composing, setComposing] = useState(Boolean(seedFormId));
  const applied = new URLSearchParams();
  for (const key of ["q", "view"]) if (searchParams.get(key)) applied.set(key, searchParams.get(key)!);
  const { items: sent, pager } = useLoadMore<AnnouncementItem>({
    items: data.sent,
    nextCursor: data.sentNextCursor,
    fetchPage: (cursor) => fetchCursorPage<AnnouncementItem>(`/api/announcements/sent?${new URLSearchParams([...applied, ["cursor", cursor]])}`),
    idOf: (a) => a.id,
    resetKey: applied.toString(),
    total: data.matching - data.pending.length,
  });
  const items = [...data.pending, ...sent];
  const toast = useToast();
  const cancel: CancelFetcher = useFetcher();
  useEffect(() => {
    if (cancel.data?.canceled === false) toast.error("It already went out.");
  }, [cancel.data, toast]);

  return (
    <div className="flex flex-col gap-5">
      <PageRowControls
        controls={[
          { key: "new", label: "New announcement", icon: Plus, primary: true, onClick: () => setComposing(true) },
        ]}
      />
      <FilterBar
        search={{ value: query, onChange: setQuery, placeholder: "Search announcements" }}
        columns={[
          choiceFilter({
            key: "status",
            label: "Status",
            icon: ListChecks,
            value: status || null,
            options: STATUSES.map((value) => ({ value, label: STATUS[value].label })),
            onChange: (next) => setStatus(next ?? ""),
          }),
        ]}
        count={filterCountText(data.matching, data.total, ["announcement", "announcements"])}
        end={<InfoTip content="Announcements reach lab members in the app, by email and Slack DM, and land in their Tasks." />}
      />

      {items.length === 0 ? (
        data.total === 0 ? (
          <EmptyState art="paper-plane" title="No announcements yet">
            Announcements you send or schedule show up here.
          </EmptyState>
        ) : (
          <NoResults title="No announcements match" onClear={() => {
              setQuery("");
              setStatus("");
            }}>
            Nothing fits the search and filter.
          </NoResults>
        )
      ) : (
        <ul className={os.panel}>
          {items.map((a, i) => (
            <li
              key={a.id}
              className={cn(
                "grid gap-4 px-6 py-5 md:grid-cols-[minmax(0,1.6fr)_minmax(0,1fr)_auto] md:items-center",
                i > 0 && "border-t border-border",
              )}
            >
              <div className="min-w-0">
                <p className="flex flex-wrap items-center gap-2">
                  <span className="min-w-0 truncate font-semibold text-foreground">{a.title}</span>
                  <Pill dot={STATUS[a.status].dot}>{STATUS[a.status].label}</Pill>
                </p>
                {a.body && <p className="mt-0.5 truncate text-sm text-muted-foreground">{a.body}</p>}
                <p className="mt-1.5 text-xs text-os-muted">
                  {a.audience} · {a.author} ·{" "}
                  {a.status === "sent" ? `Sent ${formatDateShort(a.sendAt, tz)}` : `${a.status === "failed" ? "Was due to send" : "Sends"} ${formatDateTime(a.sendAt, tz)} ${zoneLabel(new Date(a.sendAt), tz)}`}
                  {a.ccDartmouth && " · CC Dartmouth email"}
                </p>
                {a.lastError && <p className="mt-1 text-xs text-destructive">{a.lastError}</p>}
              </div>
              {a.status === "sent" ? (
                <Completion tz={tz} done={a.completed} total={a.recipients} due={a.dueAt} title={a.title} />
              ) : (
                <div className="text-sm text-muted-foreground">
                  {a.recipients} {a.recipients === 1 ? "recipient" : "recipients"}
                  {a.dueAt && <span className="text-os-muted"> · due {formatDateShort(a.dueAt, tz)}</span>}
                </div>
              )}
              <div className="flex justify-start md:justify-end">{a.status === "scheduled" && <CancelScheduled id={a.id} title={a.title} fetcher={cancel} />}</div>
            </li>
          ))}
        </ul>
      )}
      <LoadMore {...pager} />

      <Composer
        open={composing}
        onClose={() => setComposing(false)}
        onDone={() => {
          setComposing(false);
          setQuery("");
          setStatus("");
        }}
        data={data}
        seedFormId={seedFormId}
        seedAllMembers={searchParams.get("audience") === "all"}
      />
    </div>
  );
}

function Completion({ done, total, due, title, tz }: { tz: string; done: number; total: number; due: string | null; title: string }) {
  return (
    <div className="flex flex-col gap-1.5">
      <div className="flex justify-between text-sm">
        <span className="text-muted-foreground">{due ? `Done · due ${formatDateShort(due, tz)}` : "Seen"}</span>
        <span className="tabular-nums text-foreground">
          {done}/{total}
        </span>
      </div>
      <ProgressBar pct={total ? (done / total) * 100 : 0} label={`${title} completion`} />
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
            className="inline-flex items-center gap-1 font-medium text-os-accent-ink hover:underline"
          >
            <ExternalLink className="size-icon-sm" />
            Open form
          </a>
        )}
      </span>
    </div>
  );
}

type CancelFetcher = FetcherWithComponents<{ canceled?: boolean }>;

function CancelScheduled({ id, title, fetcher }: { id: string; title: string; fetcher: CancelFetcher }) {
  const confirmSubmit = useConfirmSubmit();
  return (
    <fetcher.Form
      method="post"
      onSubmit={confirmSubmit({
        title: `Cancel ${quoted(title, "this announcement")}?`,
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
  onDone: () => void;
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
    reset();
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
      confirmLabel: sendLater ? "Schedule" : "Send",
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
      onDone();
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
      isDirty={groupIds.length + userIds.length > 0 || undefined}
      title="New announcement"
      footer={
        <div className="flex justify-end gap-2">
          <ModalCancel onCancel={close} />
          <Button variant="primary" type="button" onClick={send} pending={sending}>
            {sendLater ? "Schedule" : "Send now"}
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
            className="min-h-[8rem] rounded-lg border border-border bg-popover px-1 py-1.5 text-sm text-foreground focus-within:border-os-accent-ink"
          />
          <span className="text-xs text-os-muted">Formatting and links carry through to the email.</span>
        </div>

        <fieldset className="flex flex-col gap-3">
          <legend className="mb-2 text-sm text-muted-foreground">Send to</legend>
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
                  .map((m) => ({ id: m.id, name: m.name, photoUrl: m.photoUrl, secondary: m.email }))}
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
          <DateField mode="datetime-local" value={dueAt} onChange={setDueAt} ariaLabel="Due date" className="sm:w-64" buttonClassName="w-full" />
        </label>

        <div className="flex flex-col gap-3 rounded-os-item bg-popover p-4 border border-border">
          <div className="flex items-center justify-between gap-4">
            <span className="text-sm text-foreground">Schedule for later</span>
            <Toggle tone="os" checked={sendLater} onChange={(e) => setSendLater(e.target.checked)} aria-label="Schedule for later" />
          </div>
          {sendLater && (
            <>
              <DateField mode="datetime-local" value={sendAt} onChange={setSendAt} ariaLabel="Send at" buttonClassName="w-full" />
              <span className="text-xs text-muted-foreground">
                In your time zone, {zoneLabel(sendAt ? new Date(sendAt) : new Date(), browserZone())}
              </span>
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
