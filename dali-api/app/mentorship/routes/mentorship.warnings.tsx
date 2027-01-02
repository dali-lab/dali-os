import { personOption } from "~/components/ui/PersonPicker";
import { resolvePhotoUrl } from "~/lib/photo";
import { useEffect, useMemo, useRef, useState } from "react";
import { useFetcher, useLoaderData } from "react-router";
import { ListChecks, Plus } from "lucide-react";
import type { Route } from "./+types/mentorship.warnings";
import { prisma } from "~/lib/db.server";
import { Modal, ModalFooter, ModalHeader } from "~/components/Modal";
import { FilterBar, choiceFilter } from "~/components/FilterBar";
import { PageTitle } from "~/components/PageTitle";
import { Button } from "~/components/ui/Button";
import { Avatar } from "~/components/ui/Avatar";
import { DateField } from "~/components/ui/DateField";
import { TextArea } from "~/components/ui/TextArea";
import { Field } from "~/components/ui/modal-fields";
import { Pill } from "~/components/ui/Pill";
import { Combobox } from "~/components/ui/floating";
import { useDialog } from "~/components/ui/dialog";
import { useToast } from "~/components/ui/toast";
import { modalCardClass } from "~/components/os-chrome";
import { useSearchParamChoice, useSearchParamState } from "~/hooks/useSearchParamState";
import { EMPTY_DISPLAY, formatDateShort } from "~/lib/display";
import {
  WARNING_OUTCOMES,
  validateWarning,
  type WarningStatus,
} from "../lib/warnings";
import { requireWarningsAdmin } from "../lib/warnings.server";
import { validateWarningCase, type WarningCaseInput } from "../lib/warnings";
import { MENTORSHIP_TAB_LABELS, MentorshipTabs } from "../components/MentorshipTabs";
import { LISTS } from "~/lib/page-trails";

export const handle = { breadcrumbTrail: [LISTS.mentorship, { label: MENTORSHIP_TAB_LABELS.warnings }] };

export const meta: Route.MetaFunction = () => [{ title: "Warnings · Mentorship · DALI OS" }];

type Person = { id: string; name: string; photoUrl: string | null };
type Warning = {
  id: string;
  member: Person;
  notes: string;
  occurredOn: string;
  status: WarningStatus;
};

const personName = (u: { name: string; firstName: string; lastName: string }) =>
  u.name?.trim() || `${u.firstName} ${u.lastName}`.trim();

export async function loader({ request }: Route.LoaderArgs) {
  await requireWarningsAdmin(request);
  const [rows, users] = await Promise.all([
    prisma.mentorshipWarning.findMany({
      orderBy: [{ occurredOn: "desc" }, { createdAt: "desc" }],
      include: { member: { select: { id: true, name: true, firstName: true, lastName: true, photoUrl: true } } },
    }),
    prisma.user.findMany({
      where: { membershipStatus: "Active" },
      orderBy: [{ firstName: "asc" }, { lastName: "asc" }],
      select: { id: true, name: true, firstName: true, lastName: true, photoUrl: true },
    }),
  ]);
  const warnings: Warning[] = await Promise.all(rows.map(async (w) => ({
    id: w.id,
    member: { id: w.member.id, name: personName(w.member), photoUrl: await resolvePhotoUrl(w.member.photoUrl) },
    notes: w.notes,
    occurredOn: w.occurredOn.toISOString().slice(0, 10),
    status: w.status === "resolved" ? "resolved" : "open",
  })));
  const members: Person[] = await Promise.all(
    users.map(async (u) => ({ id: u.id, name: personName(u), photoUrl: await resolvePhotoUrl(u.photoUrl) })),
  );
  return { warnings, members };
}

type ActionResult = { ok: true; message: string; intent: string } | { ok: false; error: string };

export async function action({ request }: Route.ActionArgs): Promise<ActionResult> {
  const userId = await requireWarningsAdmin(request);
  const form = await request.formData();
  const intent = String(form.get("intent") ?? "");
  const id = String(form.get("id") ?? "");

  if (intent !== "create" && !id && ["update", "status", "delete"].includes(intent)) {
    return { ok: false, error: "Pick a warning." };
  }

  if (intent === "create" || intent === "update") {
    const input = {
      memberId: String(form.get("memberId") ?? ""),
      notes: String(form.get("notes") ?? "").trim(),
      occurredOn: String(form.get("occurredOn") ?? ""),
    };
    const invalid = validateWarning(input);
    if (invalid) return { ok: false, error: invalid };
    const member = await prisma.user.findUnique({ where: { id: input.memberId }, select: { id: true } });
    if (!member) return { ok: false, error: "That member no longer exists." };
    const data = {
      memberId: input.memberId,
      notes: input.notes,
      occurredOn: new Date(`${input.occurredOn}T00:00:00.000Z`),
    };
    if (intent === "create") {
      await prisma.mentorshipWarning.create({ data: { ...data, reason: "other", createdById: userId } });
      return { ok: true, intent, message: "Warning saved." };
    }
    await prisma.mentorshipWarning.update({ where: { id }, data });
    return { ok: true, intent, message: "Warning updated." };
  }

  if (intent === "case") {
    const text = (k: string) => (form.has(k) ? String(form.get(k) ?? "").trim() : undefined);
    const input: Partial<WarningCaseInput> = {
      investigatorId: text("investigatorId"),
      linkUrl: text("linkUrl"),
      willAcceptReapp: text("willAcceptReapp") as WarningCaseInput["willAcceptReapp"] | undefined,
      stage: text("stage") as WarningCaseInput["stage"] | undefined,
      meeting1On: text("meeting1On"),
      meeting1Notes: text("meeting1Notes"),
      meeting2On: text("meeting2On"),
      meeting2Notes: text("meeting2Notes"),
    };
    const invalid = validateWarningCase(input);
    if (invalid) return { ok: false, error: invalid };
    const day = (v: string) => (v ? new Date(`${v}T00:00:00.000Z`) : null);
    const data: Record<string, unknown> = {};
    if (input.investigatorId !== undefined) data.investigatorId = input.investigatorId || null;
    if (input.linkUrl !== undefined) data.linkUrl = input.linkUrl;
    if (input.willAcceptReapp !== undefined) data.willAcceptReapp = input.willAcceptReapp ? input.willAcceptReapp === "yes" : null;
    if (input.stage !== undefined) data.stage = input.stage;
    if (input.meeting1On !== undefined) data.meeting1On = day(input.meeting1On);
    if (input.meeting1Notes !== undefined) data.meeting1Notes = input.meeting1Notes;
    if (input.meeting2On !== undefined) data.meeting2On = day(input.meeting2On);
    if (input.meeting2Notes !== undefined) data.meeting2Notes = input.meeting2Notes;
    await prisma.mentorshipWarning.update({ where: { id }, data });
    return { ok: true, intent, message: "Warning updated." };
  }

  if (intent === "outcome") {
    const outcome = WARNING_OUTCOMES.find((o) => o.value === form.get("outcome"));
    if (!outcome) return { ok: false, error: "Pick a status." };
    await prisma.mentorshipWarning.update({
      where: { id },
      data: { stage: outcome.value, status: outcome.status, willAcceptReapp: outcome.willAcceptReapp },
    });
    return { ok: true, intent, message: `Marked ${outcome.label.toLowerCase()}.` };
  }

  if (intent === "status") {
    const status = String(form.get("status"));
    if (status !== "open" && status !== "resolved") return { ok: false, error: "Invalid status." };
    await prisma.mentorshipWarning.update({ where: { id }, data: { status } });
    return { ok: true, intent, message: status === "resolved" ? "Marked resolved." : "Reopened." };
  }

  if (intent === "delete") {
    await prisma.mentorshipWarning.delete({ where: { id } });
    return { ok: true, intent, message: "Warning deleted." };
  }

  return { ok: false, error: "Unknown action." };
}

const todayIso = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
};

const formatDate = (iso: string) => formatDateShort(iso, "UTC", { withYear: true });

function StatusBadge({ status }: { status: WarningStatus }) {
  return <Pill dot={status === "open" ? "waiting" : "done"}>{status === "open" ? "Open" : "Resolved"}</Pill>;
}

export default function MentorshipWarnings() {
  const { warnings, members } = useLoaderData<typeof loader>();
  const fetcher = useFetcher<ActionResult>();
  const toast = useToast();
  const dialog = useDialog();
  const handled = useRef<unknown>(null);
  const [query, setQuery] = useSearchParamState("q", { debounceMs: 250 });
  const [status, setStatus] = useSearchParamChoice("status", ["", "open", "resolved"] as const, "");
  const [panelState, setPanelState] = useState<{ mode: "create" } | { mode: "edit"; id: string } | null>(null);

  useEffect(() => {
    const d = fetcher.data;
    if (!d || handled.current === d) return;
    handled.current = d;
    if (d.ok) toast.success(d.message);
    else toast.error(d.error);
  }, [fetcher.data, toast]);

  const shown = useMemo(() => {
    const q = query.trim().toLowerCase();
    return warnings.filter(
      (w) => (!status || w.status === status) && (!q || w.member.name.toLowerCase().includes(q)),
    );
  }, [warnings, query, status]);

  const active = panelState?.mode === "edit" ? warnings.find((w) => w.id === panelState.id) : undefined;
  const busy = fetcher.state !== "idle";

  return (
    <main className="flex flex-col gap-6">
      <PageTitle hidden>Warnings</PageTitle>
      <MentorshipTabs
        open="warnings"
        canOpenWarnings
        controls={[
          { key: "add-warning", label: "Add warning", icon: Plus, primary: true, onClick: () => setPanelState({ mode: "create" }) },
        ]}
      />
      <FilterBar
        search={{ value: query, onChange: setQuery, placeholder: "Search members" }}
        columns={[
          choiceFilter<WarningStatus>({
            key: "status",
            label: "Status",
            icon: ListChecks,
            value: status || null,
            options: [
              { value: "open", label: "Open" },
              { value: "resolved", label: "Resolved" },
            ],
            onChange: (next) => setStatus(next ?? ""),
          }),
        ]}
      />

      {shown.length === 0 ? (
        <p className="text-sm text-muted-foreground">{warnings.length === 0 ? "No warnings recorded." : "No warnings match."}</p>
      ) : (
        <ul className="grid gap-4 md:grid-cols-2">
          {shown.map((w) => (
            <li key={w.id}>
              <article
                aria-label={`Warning for ${w.member.name}`}
                className="flex h-full flex-col gap-4 rounded-os-card border border-border bg-background p-5"
              >
                <div className="flex items-center gap-3">
                  <Avatar name={w.member.name} photoUrl={w.member.photoUrl} size="md" />
                  <div className="min-w-0">
                    <p className="truncate font-medium">{w.member.name}</p>
                    <StatusBadge status={w.status} />
                  </div>
                </div>
                <dl className="grid grid-cols-[4rem_1fr] gap-y-2 text-sm">
                  <dt className="text-muted-foreground">Date</dt>
                  <dd>{formatDate(w.occurredOn)}</dd>
                  <dt className="text-muted-foreground">Notes</dt>
                  <dd className="whitespace-pre-wrap">{w.notes || <span className="text-muted-foreground">{EMPTY_DISPLAY}</span>}</dd>
                </dl>
                <div className="mt-auto flex flex-wrap items-center gap-2 pt-1">
                  <Button
                    variant="ghost"
                    size="sm"
                    tone="danger"
                    className="mr-auto"
                    disabled={busy}
                    onClick={async () => {
                      const ok = await dialog.confirm({
                        title: "Delete this warning?",
                        description: `This permanently removes the warning for ${w.member.name}.`,
                        confirmLabel: "Delete",
                        tone: "destructive",
                      });
                      if (ok) fetcher.submit({ intent: "delete", id: w.id }, { method: "post" });
                    }}
                  >
                    Delete
                  </Button>
                  <Button variant="secondary" size="sm" onClick={() => setPanelState({ mode: "edit", id: w.id })}>
                    Edit
                  </Button>
                  <Button
                    variant="secondary"
                    size="sm"
                    disabled={busy}
                    onClick={() =>
                      fetcher.submit(
                        { intent: "status", id: w.id, status: w.status === "open" ? "resolved" : "open" },
                        { method: "post" },
                      )
                    }
                  >
                    {w.status === "open" ? "Mark resolved" : "Reopen"}
                  </Button>
                </div>
              </article>
            </li>
          ))}
        </ul>
      )}

      {panelState?.mode === "create" && (
        <WarningModal key="create" mode="create" members={members} onClose={() => setPanelState(null)} />
      )}
      {active && (
        <WarningModal key={active.id} mode="edit" warning={active} members={members} onClose={() => setPanelState(null)} />
      )}
    </main>
  );
}

function WarningModal({
  mode,
  warning,
  members,
  onClose,
}: {
  mode: "create" | "edit";
  warning?: Warning;
  members: Person[];
  onClose: () => void;
}) {
  const fetcher = useFetcher<ActionResult>();
  const toast = useToast();
  const [memberId, setMemberId] = useState(warning?.member.id ?? "");
  const [notes, setNotes] = useState(warning?.notes ?? "");
  const [date, setDate] = useState(warning?.occurredOn ?? todayIso());
  const [error, setError] = useState<string | null>(null);
  const memberRef = useRef<HTMLInputElement>(null);
  const handled = useRef<unknown>(null);

  const busy = fetcher.state !== "idle";
  const titleId = "mentorship-warning-modal-title";

  useEffect(() => {
    const d = fetcher.data;
    if (!d || handled.current === d) return;
    handled.current = d;
    if (d.ok) {
      toast.success(d.message);
      onClose();
    } else {
      setError(d.error);
    }
  }, [fetcher.data, onClose, toast]);

  const submit = (fields: Record<string, string>) => fetcher.submit(fields, { method: "post" });

  const save = () => {
    const invalid = validateWarning({ memberId, notes, occurredOn: date });
    if (invalid) return setError(invalid);
    setError(null);
    submit({
      intent: mode === "create" ? "create" : "update",
      ...(warning ? { id: warning.id } : {}),
      memberId,
      notes,
      occurredOn: date,
    });
  };

  const memberOptions = members.map(personOption);

  return (
    <Modal open onClose={onClose} labelledBy={titleId} disableEscape={busy} containerClassName={modalCardClass()} initialFocusRef={memberRef}>
      <ModalHeader
        titleId={titleId}
        title={mode === "create" ? "Add warning" : "Edit warning"}
        onClose={onClose}
      />

      <form
          className="flex flex-col gap-4"
          onSubmit={(e) => {
            e.preventDefault();
            save();
          }}
        >
          <Field label="Member">
            <Combobox
              value={memberId}
              options={memberOptions}
              onChange={setMemberId}
              ariaLabel="Member"
              placeholder="Search members"
              emptyLabel="No members found"
            />
          </Field>
          <Field label="Notes">
            <TextArea
              rows={4}
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="Describe the concern or relevant context"
            />
          </Field>
          <Field label="Date">
            <DateField mode="date" value={date} onChange={setDate} ariaLabel="Date" />
          </Field>
          {mode === "create" && (
            <p className="text-sm text-muted-foreground">
              Status: <span className="font-medium text-foreground">Open</span>
            </p>
          )}
          {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
          <ModalFooter onCancel={onClose} cancelDisabled={busy}>
            <Button type="submit" pending={busy}>
              Save warning
            </Button>
          </ModalFooter>
      </form>
    </Modal>
  );
}
