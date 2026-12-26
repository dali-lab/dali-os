import { useEffect, useRef, useState, type ReactNode } from "react";
import { Form, useFetcher, useFormAction, useSubmit } from "react-router";
import { ChevronDown, ChevronLeft, ChevronRight, ChevronUp, EyeOff, X } from "lucide-react";
import { useDialogDirty } from "~/components/Modal";
import { FilterBar, dateRangeFilter } from "~/components/FilterBar";
import { StatusCounts } from "~/components/StatusCounts";
import { Button } from "~/components/ui/Button";
import { Card } from "~/components/ui/Card";
import { useConfirmSubmit } from "~/components/ui/dialog";
import { Drawer } from "~/components/ui/Drawer";
import { EmptyState } from "~/components/ui/empty-state/EmptyState";
import { NoResults } from "~/components/ui/empty-state/NoResults";
import { IconButton } from "~/components/ui/IconButton";
import { Notice } from "~/components/ui/Notice";
import { StatusTag } from "~/components/ui/Pill";
import { SaveStatus, type SaveState } from "~/components/ui/SaveStatus";
import { Table } from "~/components/ui/Table";
import { TextArea } from "~/components/ui/TextArea";
import { useIsMobile } from "~/hooks/useIsMobile";
import { useSearchParamState } from "~/hooks/useSearchParamState";
import { cn } from "~/lib/cn";
import { displayEmail, formatDateShort, formatDateTime } from "~/lib/display";
import { getZonedYMD, APPLICATION_TZ } from "~/lib/timezone";
import type { FormAnswerRow } from "~/forms/lib/answer-rows.server";
import { ApplicationAnswers } from "~/education/components/ApplicationAnswers";
import { approveAllConfirm } from "~/education/lib/approve-all-copy";

export type ReviewApplication = {
  id: string;
  status: string;
  submittedAt: string | Date | null;
  waitlistRank: number | null;
  applicant: {
    id: string;
    firstName: string;
    lastName: string;
    daliEmail: string | null;
    dartmouthEmail: string | null;
    netId: string | null;
  };
  formSubmission: unknown | null;
  answerRows: FormAnswerRow[];
  note: { feedback: string | null; internalNote: string | null } | null;
};

const STATUSES = [
  { value: "Submitted", label: "In review", dot: "waiting" },
  { value: "Approved", label: "Accepted", dot: "done" },
  { value: "Waitlisted", label: "Waitlisted", dot: "waiting" },
  { value: "Rejected", label: "Rejected", dot: "stopped" },
  { value: "Withdrawn", label: "Withdrawn", dot: "unset" },
] as const;
type Status = (typeof STATUSES)[number]["value"];

const DECISIONS = {
  Rejected: { label: "Reject", ask: (name: string) => `Reject ${name}?` },
  Waitlisted: { label: "Waitlist", ask: (name: string) => `Move ${name} to the waitlist?` },
  Approved: { label: "Accept", ask: (name: string) => `Accept ${name}?` },
} as const;

const nameOf = (a: ReviewApplication) => `${a.applicant.firstName} ${a.applicant.lastName}`.trim();
const emailOf = (a: ReviewApplication) => displayEmail(a.applicant) ?? "";

export function ordinal(n: number): string {
  const teen = n % 100 >= 11 && n % 100 <= 13;
  return `${n}${teen ? "th" : (["th", "st", "nd", "rd"][n % 10] ?? "th")}`;
}

function ApplicationStatus({ a }: { a: ReviewApplication }) {
  const status = STATUSES.find((s) => s.value === a.status) ?? STATUSES[0];
  return (
    <StatusTag word={status.label}>
      {a.status === "Waitlisted" && a.waitlistRank !== null ? `Waitlisted, ${ordinal(a.waitlistRank)}` : status.label}
    </StatusTag>
  );
}

const dayOf = (at: string | Date) => {
  const { year, month, day } = getZonedYMD(new Date(at), APPLICATION_TZ);
  return `${year}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
};

export function ApplicationsTab({
  applications,
  hasCertificates,
  seatsLeft,
}: {
  applications: ReviewApplication[];
  hasCertificates: boolean;
  seatsLeft: number;
}) {
  const confirmSubmit = useConfirmSubmit();
  const phone = useIsMobile();
  const [query, setQuery] = useSearchParamState("q", { debounceMs: 250 });
  const [rawStatus, setStatus] = useSearchParamState("status");
  const [from, setFrom] = useSearchParamState("from");
  const [to, setTo] = useSearchParamState("to");
  const [picked, setPicked] = useState<string | null>();
  const [drafts] = useState<NoteDrafts>(() => new Map());
  const status = STATUSES.find((s) => s.value === rawStatus)?.value ?? null;

  if (applications.length === 0) {
    return (
      <EmptyState art="application-stack" title="No applications yet">
        People who apply show up here, and you accept or reject them.
      </EmptyState>
    );
  }

  const words = query.trim().toLowerCase();
  const matching = applications.filter((a) => {
    const day = a.submittedAt ? dayOf(a.submittedAt) : "";
    return (
      (!words || `${nameOf(a)} ${emailOf(a)}`.toLowerCase().includes(words)) && (!from || (day !== "" && day >= from)) && (!to || (day !== "" && day <= to))
    );
  });
  const counts = STATUSES.map((s) => ({ ...s, count: matching.filter((a) => a.status === s.value).length })).filter(
    (s) => s.value !== "Withdrawn" || s.count > 0 || status === "Withdrawn",
  );
  const order = STATUSES.map((s) => s.value as string);
  const shown = matching
    .filter((a) => !status || a.status === status)
    .sort(
      (a, b) =>
        order.indexOf(a.status) - order.indexOf(b.status) ||
        (a.waitlistRank ?? 0) - (b.waitlistRank ?? 0) ||
        +new Date(a.submittedAt ?? 0) - +new Date(b.submittedAt ?? 0),
    );
  const found = shown.findIndex((a) => a.id === picked);
  const at = found >= 0 || phone || picked === null ? found : 0;
  const selected = shown[at] ?? null;
  const pending = applications.filter((a) => a.status === "Submitted").length;
  const waitlist = status === "Waitlisted";
  const ranked = applications.filter((a) => a.status === "Waitlisted").sort((a, b) => (a.waitlistRank ?? 0) - (b.waitlistRank ?? 0));
  const narrowed = words !== "" || !!from || !!to;
  const clear = () => {
    setQuery("");
    setStatus("");
    setFrom("");
    setTo("");
  };

  const closeDrawer = () => {
    if (selected && drafts.get(selected.id)?.failed) drafts.delete(selected.id);
    setPicked(null);
  };

  const position = `${at + 1} of ${shown.length}`;
  const steps = (
    <>
      <IconButton label="Previous application" icon={ChevronLeft} size="md" disabled={at <= 0} onClick={() => setPicked(shown[at - 1]?.id ?? null)} />
      <IconButton
        label="Next application"
        icon={ChevronRight}
        size="md"
        disabled={at >= shown.length - 1}
        onClick={() => setPicked(shown[at + 1]?.id ?? null)}
      />
    </>
  );

  return (
    <div className={cn("grid items-start gap-6", selected && !phone && "lg:grid-cols-[minmax(0,1fr)_360px]")}>
      <div className="flex min-w-0 flex-col gap-4">
        <FilterBar
          search={{ value: query, onChange: setQuery, placeholder: "Search applications" }}
          columns={[
            dateRangeFilter({
              key: "applied",
              label: "Applied",
              from,
              to,
              onChange: (next) => {
                if (next.from !== undefined) setFrom(next.from);
                if (next.to !== undefined) setTo(next.to);
              },
            }),
          ]}
          onClearAll={() => {
            setFrom("");
            setTo("");
          }}
          end={
            pending > 0 && (
              <Form method="post" onSubmit={confirmSubmit(approveAllConfirm(pending))}>
                <input type="hidden" name="intent" value="approve-all-pending" />
                <Button type="submit" variant="secondary" disabledReason={seatsLeft <= 0 && "Every seat is filled."}>
                  Accept all {pending} in review
                </Button>
              </Form>
            )
          }
        />
        <StatusCounts<Status> counts={counts} value={status} onChange={(s) => setStatus(s ?? "")} total={matching.length} />
        {waitlist && shown.length > 0 && (
          <p className="text-sm text-muted-foreground">
            When a seat opens before sign-up closes, the first person here gets it. Changing the order doesn't email anyone.
          </p>
        )}
        {shown.length === 0 ? (
          <NoResults title="No applications match" onClear={clear} />
        ) : (
          <Table>
            <thead>
              <tr>
                {waitlist && <th>Place</th>}
                <th>Applicant</th>
                {!waitlist && <th>Status</th>}
                <th className="text-right">Applied</th>
                {waitlist && (
                  <th>
                    <span className="sr-only">Change the order</span>
                  </th>
                )}
              </tr>
            </thead>
            <tbody>
              {shown.map((a) => (
                <tr key={a.id} data-selected={selected?.id === a.id || undefined}>
                  {waitlist && <td className="tabular-nums">{a.waitlistRank !== null && ordinal(a.waitlistRank)}</td>}
                  <td>
                    <button type="button" onClick={() => setPicked(a.id)} className="block max-w-full text-left">
                      <span className="block font-medium text-foreground hover:underline">{nameOf(a)}</span>
                      <span className="block truncate text-xs text-muted-foreground">{emailOf(a)}</span>
                    </button>
                  </td>
                  {!waitlist && (
                    <td>
                      <ApplicationStatus a={a} />
                    </td>
                  )}
                  <td className="whitespace-nowrap text-right text-muted-foreground">{a.submittedAt && formatDateShort(a.submittedAt)}</td>
                  {waitlist && (
                    <td>
                      <span className="flex justify-end gap-1">
                        <MoveButton a={a} direction="up" disabled={a.id === ranked[0]?.id} narrowed={narrowed} />
                        <MoveButton a={a} direction="down" disabled={a.id === ranked.at(-1)?.id} narrowed={narrowed} />
                      </span>
                    </td>
                  )}
                </tr>
              ))}
            </tbody>
          </Table>
        )}
      </div>

      {selected &&
        (phone ? (
          <Drawer open onClose={closeDrawer} title={position} headerActions={steps} footer={<Decisions key={selected.id} a={selected} />}>
            <div className="min-h-0 flex-1 overflow-y-auto px-5 pb-5">
              <ApplicationDetail key={selected.id} a={selected} hasCertificates={hasCertificates} drafts={drafts} />
            </div>
          </Drawer>
        ) : (
          <aside
            aria-label="Application"
            className="overflow-hidden rounded-os-card border border-border bg-card lg:sticky lg:top-6 lg:flex lg:max-h-[calc(100dvh-6rem)] lg:flex-col"
          >
            <div className="flex items-center gap-1 border-b border-border py-2 pl-5 pr-2 text-sm text-foreground">
              <span className="mr-auto tabular-nums">{position}</span>
              {steps}
              <IconButton label="Close" icon={X} size="md" onClick={() => setPicked(null)} />
            </div>
            <div className="min-h-0 flex-1 overflow-y-auto p-5">
              <ApplicationDetail key={selected.id} a={selected} hasCertificates={hasCertificates} drafts={drafts} />
            </div>
            <div className="border-t border-border px-5 py-3.5">
              <Decisions key={selected.id} a={selected} />
            </div>
          </aside>
        ))}
    </div>
  );
}

function MoveButton({
  a,
  direction,
  disabled,
  narrowed,
}: {
  a: ReviewApplication;
  direction: "up" | "down";
  disabled: boolean;
  narrowed: boolean;
}) {
  return (
    <Form method="post">
      <input type="hidden" name="intent" value="move-waitlist-entry" />
      <input type="hidden" name="applicationId" value={a.id} />
      <input type="hidden" name="direction" value={direction} />
      <IconButton
        label={`Move ${nameOf(a)} ${direction}`}
        icon={direction === "up" ? ChevronUp : ChevronDown}
        size="md"
        type="submit"
        disabled={disabled}
        disabledReason={narrowed && "Clear the search and dates to change the order."}
      />
    </Form>
  );
}

function Decisions({ a }: { a: ReviewApplication }) {
  const confirmSubmit = useConfirmSubmit();
  const fetcher = useFetcher<{ error?: string }>();
  const deciding = fetcher.formData?.get("status");
  return (
    <div className="flex flex-wrap items-center gap-2">
      {fetcher.state === "idle" && fetcher.data?.error && (
        <Notice tone="danger" className="w-full">
          {fetcher.data.error}
        </Notice>
      )}
      {(Object.keys(DECISIONS) as (keyof typeof DECISIONS)[])
        .filter((s) => s !== a.status)
        .map((s) => (
          <fetcher.Form
            key={s}
            method="post"
            className={s === "Approved" ? "ml-auto" : undefined}
            onSubmit={confirmSubmit({
              title: DECISIONS[s].ask(nameOf(a)),
              description: "They get an email with your decision.",
              confirmLabel: DECISIONS[s].label,
              tone: s === "Rejected" ? "destructive" : undefined,
            })}
          >
            <input type="hidden" name="intent" value="decide-application" />
            <input type="hidden" name="applicationId" value={a.id} />
            <input type="hidden" name="status" value={s} />
            <Button type="submit" variant={s === "Approved" ? "primary" : "secondary"} tone={s === "Rejected" ? "danger" : undefined} pending={deciding === s} disabled={!!deciding}>
              {DECISIONS[s].label}
            </Button>
          </fetcher.Form>
        ))}
    </div>
  );
}

function ApplicationDetail({ a, hasCertificates, drafts }: { a: ReviewApplication; hasCertificates: boolean; drafts: NoteDrafts }) {
  return (
    <div className="flex flex-col gap-4">
      <div>
        <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1">
          <h2 className="text-base font-semibold text-foreground">{nameOf(a)}</h2>
          <ApplicationStatus a={a} />
        </div>
        <p className="mt-1 break-words text-xs text-muted-foreground">
          {[emailOf(a), a.submittedAt && `Applied ${formatDateTime(a.submittedAt)}`].filter(Boolean).join(". ")}
        </p>
      </div>
      {a.formSubmission ? <ApplicationAnswers rows={a.answerRows} /> : <p className="text-sm text-muted-foreground">No answers recorded.</p>}
      <NotesFields a={a} hasCertificates={hasCertificates} drafts={drafts} />
    </div>
  );
}

type Notes = { feedback: string; internalNote: string };
/** Only what was edited, kept until the save goes through, so it survives moving between people. */
type NoteDraft = { lanes: Partial<Notes>; unsent: boolean; failed: boolean };
type NoteDrafts = Map<string, NoteDraft>;

function NotesFields({ a, hasCertificates, drafts }: { a: ReviewApplication; hasCertificates: boolean; drafts: NoteDrafts }) {
  const fetcher = useFetcher<{ error?: string }>();
  const submit = useSubmit();
  const here = useFormAction();
  const [action] = useState(here);
  const [notes, setNotes] = useState<Notes>({
    feedback: a.note?.feedback ?? "",
    internalNote: a.note?.internalNote ?? "",
    ...drafts.get(a.id)?.lanes,
  });
  const [status, setStatus] = useState<SaveState>("idle");
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const sent = useRef<Partial<Notes> | null>(null);
  useDialogDirty(status === "error");

  const takeUnsent = () => {
    if (timer.current) clearTimeout(timer.current);
    const draft = drafts.get(a.id);
    if (!draft?.unsent) return null;
    draft.unsent = false;
    draft.failed = false;
    return { ...draft.lanes };
  };
  const bodyOf = (lanes: Partial<Notes>) => ({ intent: "save-student-note", applicationId: a.id, ...lanes });
  const send = () => {
    const lanes = takeUnsent();
    if (!lanes) return;
    sent.current = lanes;
    void fetcher.submit(bodyOf(lanes), { method: "post", action });
  };

  // Prev, Next, Close and leaving the page unmount this, and what was typed last has to be saved first.
  useEffect(
    () => () => {
      const lanes = takeUnsent();
      if (!lanes) return;
      setStatus("idle");
      void submit(bodyOf(lanes), { method: "post", navigate: false, action });
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [],
  );

  useEffect(() => {
    const saved = sent.current;
    if (fetcher.state !== "idle" || !saved) return;
    sent.current = null;
    const draft = drafts.get(a.id);
    if (draft?.unsent) return;
    if (fetcher.data?.error) {
      if (draft) Object.assign(draft, { unsent: true, failed: true });
      setStatus("error");
      return;
    }
    drafts.delete(a.id);
    setStatus("saved");
  }, [fetcher.state, fetcher.data, drafts, a.id]);

  const change = (patch: Partial<Notes>) => {
    setNotes((n) => ({ ...n, ...patch }));
    setStatus("saving");
    const draft = drafts.get(a.id);
    const isSaved = ([key, value]: [string, string]) => !draft?.unsent && value.trim() === (a.note?.[key as keyof Notes] ?? "");
    const kept = Object.fromEntries(Object.entries(draft?.lanes ?? {}).filter((lane) => !isSaved(lane)));
    drafts.set(a.id, { lanes: { ...kept, ...patch }, unsent: true, failed: false });
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(send, 800);
  };
  const retry = () => {
    setStatus("saving");
    send();
  };

  const field = (key: keyof Notes, label: string, placeholder: string, hint: string, end?: ReactNode) => (
    <label className="block">
      <span className="flex items-center justify-between gap-2">
        <span className="os-field-label">{label}</span>
        {end}
      </span>
      <TextArea
        rows={2}
        value={notes[key]}
        onChange={(e) => change({ [key]: e.target.value })}
        placeholder={placeholder}
        className="mt-1.5 w-full"
      />
      <span className="os-field-hint block">{hint}</span>
    </label>
  );

  return (
    <div className="flex flex-col gap-4">
      {field(
        "feedback",
        "Feedback for the student",
        "What they did well, what to try next",
        hasCertificates ? "The student reads this on the course page and with their certificate." : "The student reads this on the course page.",
        <SaveStatus state={status} onRetry={retry} />,
      )}
      <Card tone="warning" className="p-4">
        {field(
          "internalNote",
          "Note for hiring",
          "Anything the hiring team should know",
          "Instructors and the hiring team can read this.",
          <span className="inline-flex items-center gap-1 text-xs font-medium">
            <EyeOff className="size-icon-sm" aria-hidden />
            Student never sees this
          </span>,
        )}
      </Card>
    </div>
  );
}
