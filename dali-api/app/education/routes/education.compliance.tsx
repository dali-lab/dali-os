import { useState } from "react";
import {
  Form,
  Link,
  redirect,
  useActionData,
  useLoaderData,
  useNavigate,
  useNavigation,
  useSearchParams,
} from "react-router";
import { Check } from "lucide-react";
import { redirectToLogin } from "~/lib/login-next";
import type { Route } from "./+types/education.compliance";
import { requireAuth } from "~/lib/auth";
import { isCore } from "~/lib/roles";
import { resolveTermFilter } from "~/lib/terms";
import { resolvePhotoUrl } from "~/lib/photo";
import {
  ceOfferingsForTerm,
  complianceForTerm,
  remindNonCompliant,
  saveCeEdit,
  type CeCompletionChoice,
  type CeStatusRow,
} from "~/education/lib/ce-credits.server";
import {
  CE_EARNED_ADMIN,
  CE_EARNED_NONE,
  CE_STATE_LABEL,
  automaticOutcome,
} from "~/education/lib/ce-status";
import { redirectDartmouthToPortal } from "~/education/lib/access.server";
import { TermFilter } from "~/components/TermFilter";
import { Modal, ModalFooter, ModalHeader } from "~/components/Modal";
import { Avatar } from "~/components/ui/Avatar";
import { Button } from "~/components/ui/Button";
import { TextArea } from "~/components/ui/TextArea";
import { Checkbox } from "~/components/ui/Checkbox";
import { EmptyState } from "~/components/ui/empty-state/EmptyState";
import { PagerLinks } from "~/components/ui/Pager";
import { Pill } from "~/components/ui/Pill";
import { ProgressBar } from "~/components/ui/ProgressBar";
import { SearchInput } from "~/components/ui/SearchInput";
import { Segmented } from "~/components/ui/Segmented";
import { Select } from "~/components/ui/floating";
import { useConfirmSubmit } from "~/components/ui/dialog";
import { modalCardClass, useOsChrome } from "~/components/os-chrome";
import { useUserTimeZone } from "~/hooks/useUserTimeZone";
import { cn } from "~/lib/cn";

export const PAGE_SIZE = 8;

export const meta: Route.MetaFunction = () => [{ title: "CE compliance · DALI OS" }];

export async function loader({ request }: Route.LoaderArgs) {
  const auth = await requireAuth(request);
  if (!auth.ok) return redirectToLogin(request);
  const portalRedirect = redirectDartmouthToPortal(auth);
  if (portalRedirect) return portalRedirect;
  if (!(await isCore(auth.user.sub))) return redirect("/education");

  const url = new URL(request.url);
  const { terms, selected, termId } = await resolveTermFilter(request, { default: "started" });
  const effectiveTermId = termId ?? terms[0]?.id ?? null;
  const [all, offerings] = effectiveTermId
    ? await Promise.all([complianceForTerm(effectiveTermId), ceOfferingsForTerm(effectiveTermId)])
    : [[], []];

  const q = (url.searchParams.get("q") ?? "").trim();
  const filtered = q
    ? all.filter((r) => r.name.toLowerCase().includes(q.toLowerCase()))
    : all;
  const pageCount = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
  const page = Math.min(pageCount, Math.max(1, Number(url.searchParams.get("page")) || 1));
  const withPhoto = async (r: (typeof all)[number]) => ({ ...r, photoUrl: await resolvePhotoUrl(r.photoUrl) });
  const find = async (param: string) => {
    const id = url.searchParams.get(param);
    const row = id ? all.find((r) => r.userId === id) : undefined;
    return row ? withPhoto(row) : null;
  };
  const [rows, editing, viewing] = await Promise.all([
    Promise.all(filtered.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE).map(withPhoto)),
    find("member"),
    find("view"),
  ]);

  return {
    terms,
    selected,
    termId: effectiveTermId,
    termCode: terms.find((t) => t.id === effectiveTermId)?.code ?? "",
    q,
    page,
    pageCount,
    rows,
    total: all.length,
    shown: filtered.length,
    completed: all.filter((r) => r.compliant).length,
    needSession: all.filter((r) => r.state === "credit_due").length,
    needReflection: all.filter((r) => r.state === "reflection_due").length,
    offerings,
    editing,
    viewing,
  };
}

export async function action({ request }: Route.ActionArgs) {
  const auth = await requireAuth(request);
  if (!auth.ok) return auth.response;
  if (!(await isCore(auth.user.sub)))
    return Response.json({ error: "Forbidden" }, { status: 403 });

  const formData = await request.formData();
  const intent = formData.get("intent");
  if (intent === "remind-non-compliant") {
    const termId = String(formData.get("termId") ?? "");
    if (!termId) return Response.json({ error: "No term selected" }, { status: 400 });
    const result = await remindNonCompliant({ termId, actorId: auth.user.sub });
    return { ok: true, reminded: result.reminded };
  }
  if (intent !== "save-ce") return Response.json({ error: "Unknown intent" }, { status: 400 });
  const result = await saveCeEdit({
    request,
    userId: String(formData.get("userId") ?? ""),
    termId: String(formData.get("termId") ?? ""),
    earnedFrom: String(formData.get("earnedFrom") ?? ""),
    completion: String(formData.get("completion") ?? "") as CeCompletionChoice,
    note: String(formData.get("note") ?? ""),
    actorId: auth.user.sub,
  });
  if ("error" in result) return { error: result.error };
  const back = new URL(request.url);
  back.searchParams.delete("member");
  return redirect(`${back.pathname}${back.search}`);
}

const TYPE_LABEL = { Workshop: "Workshop", Miniseries: "Miniseries", Fellowship: "Fellowship" };

type Offering = {
  offeringId: string;
  offeringTitle: string;
  offeringType: keyof typeof TYPE_LABEL;
};

function uniqueOfferings<T extends Offering>(list: T[]): T[] {
  const seen = new Set<string>();
  return list.filter((o) => (seen.has(o.offeringId) ? false : (seen.add(o.offeringId), true)));
}

function useDayFormat() {
  const tz = useUserTimeZone();
  return new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric", timeZone: tz });
}

function EditCeModal({
  row,
  termId,
  termCode,
  offerings,
  error,
  onClose,
}: {
  row: CeStatusRow;
  termId: string;
  termCode: string;
  offerings: Offering[];
  error?: string;
  onClose: () => void;
}) {
  const chrome = useOsChrome();
  const navigation = useNavigation();
  const [earnedFrom, setEarnedFrom] = useState(row.earnedFrom);
  const [completion, setCompletion] = useState<CeCompletionChoice>(row.completion ?? "auto");

  const options = [
    ...uniqueOfferings<Offering>([...offerings, ...row.attended]).map((o) => ({
      value: o.offeringId,
      label: o.offeringTitle,
      description: TYPE_LABEL[o.offeringType],
    })),
    {
      value: CE_EARNED_ADMIN,
      label: "Granted by admin",
      description: row.grants[0]?.reason ?? "Async CEC check-in",
    },
    { value: CE_EARNED_NONE, label: "No credit yet" },
  ];
  const checkedIn = row.attended.some((a) => !a.addedByAdmin);
  const hasCredit = earnedFrom !== CE_EARNED_NONE || checkedIn;

  return (
    <Modal open onClose={onClose} labelledBy="edit-ce-title" containerClassName={modalCardClass("max-w-lg")}>
      <ModalHeader
        titleId="edit-ce-title"
        onClose={onClose}
        title={
          <span className="flex flex-col gap-1">
            <span className={chrome.heading}>Edit CE · {termCode}</span>
            <span>{row.name}</span>
          </span>
        }
      />
      <Form method="post" className={cn(chrome.formClass, "flex flex-col gap-5")}>
        <input type="hidden" name="intent" value="save-ce" />
        <input type="hidden" name="userId" value={row.userId} />
        <input type="hidden" name="termId" value={termId} />
        <input type="hidden" name="completion" value={completion} />
        <div className="os-field-group">
          <span className="os-field-label">Credit earned from</span>
          <Select
            name="earnedFrom"
            value={earnedFrom}
            onChange={setEarnedFrom}
            options={options}
            ariaLabel="Credit earned from"
          />
          {checkedIn && (
            <p className="os-field-hint">
              Checked in at a session. Change that in the offering's attendance.
            </p>
          )}
        </div>
        <div className="os-field-group">
          <span className="os-field-label">Complete</span>
          <Segmented<CeCompletionChoice>
            value={completion}
            onChange={setCompletion}
            ariaLabel="Complete"
            pill
            options={[
              { value: "auto", label: "Automatic" },
              { value: "Complete", label: "Mark complete" },
              { value: "NotComplete", label: "Mark not complete" },
            ]}
          />
          <p className="os-field-hint">{automaticOutcome(hasCredit, row.reflection !== null)}</p>
        </div>
        <label className="os-field-group">
          <span>Admin note</span>
          <TextArea
            name="note"
            rows={2}
            maxLength={1000}
            defaultValue={row.note ?? ""}
            placeholder="Why this was changed (optional)"
          />
        </label>
        {error && (
          <p role="alert" className="text-sm text-destructive">
            {error}
          </p>
        )}
        <ModalFooter onCancel={onClose} className="border-t border-border pt-4">
          <Button type="submit" disabled={navigation.state === "submitting"}>
            Save
          </Button>
        </ModalFooter>
      </Form>
    </Modal>
  );
}

function ResponseModal({ row, onClose }: { row: CeStatusRow; onClose: () => void }) {
  const chrome = useOsChrome();
  const fmt = useDayFormat();
  const reflection = row.reflection!;
  const session = row.attended.find((a) => a.sessionId === reflection.sessionId);
  return (
    <Modal open onClose={onClose} labelledBy="ce-response-title" containerClassName={modalCardClass("max-w-lg")}>
      <ModalHeader
        titleId="ce-response-title"
        onClose={onClose}
        title={row.name}
        subtitle={`On ${session ? session.offeringTitle : "an admin-granted credit"}, updated ${fmt.format(new Date(reflection.updatedAt))}`}
      />
      <p className={cn(chrome.bodyText, "whitespace-pre-wrap text-foreground")}>{reflection.body}</p>
    </Modal>
  );
}

export function ComplianceStatusPill({ compliant }: { compliant: boolean }) {
  return compliant ? (
    <Pill size="sm" dot="success">
      Met
    </Pill>
  ) : (
    <span className="inline-flex items-center whitespace-nowrap rounded-full bg-os-red/15 px-2.5 py-0.5 text-xs font-medium text-[color-mix(in_srgb,var(--color-os-red)_65%,var(--color-os-fg))]">
      Not yet
    </span>
  );
}

export default function CECompliance() {
  const data = useLoaderData<typeof loader>();
  const { terms, selected, termId, rows, editing, viewing } = data;
  const actionData = useActionData<{ error?: string; reminded?: number }>();
  const chrome = useOsChrome();
  const confirmSubmit = useConfirmSubmit();
  const navigate = useNavigate();
  const [params] = useSearchParams();

  const hrefWith = (changes: Record<string, string | null>) => {
    const next = new URLSearchParams(params);
    for (const [k, v] of Object.entries(changes)) {
      if (v === null) next.delete(k);
      else next.set(k, v);
    }
    const s = next.toString();
    return s ? `?${s}` : "?";
  };
  const go = (changes: Record<string, string | null>) =>
    navigate(hrefWith(changes), { preventScrollReset: true });

  const toRemind = data.needSession + data.needReflection;
  const remindDescription = [
    data.needSession > 0 &&
      `${data.needSession} need${data.needSession === 1 ? "s" : ""} to attend a session`,
    data.needReflection > 0 &&
      `${data.needReflection} need${data.needReflection === 1 ? "s" : ""} to write a reflection`,
  ]
    .filter(Boolean)
    .join(", ");

  const pct = data.total ? (data.completed / data.total) * 100 : 0;

  return (
    <div className="flex flex-col gap-5">
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div className="flex flex-col gap-2">
          <h1 className="sr-only">CE compliance</h1>
          <ProgressBar pct={pct} tone="success" className="w-64" />
          <p className="text-xs text-os-grey">
            <span className="font-semibold text-foreground">
              {data.completed}/{data.total}
            </span>{" "}
            lab members completed CE
          </p>
        </div>
        <div className="flex items-center gap-2">
          <TermFilter
            terms={terms}
            selected={selected}
            includeAll={false}
            replace
            clearOnChange={["page", "member", "view"]}
          />
          {termId && toRemind > 0 && (
            <Form
              method="post"
              onSubmit={confirmSubmit({
                title: `Remind ${toRemind} member${toRemind === 1 ? "" : "s"}?`,
                description: `${remindDescription}. Each gets an in-app nudge about their next step, and an email if their settings allow it.`,
                confirmLabel: "Send reminders",
              })}
            >
              <input type="hidden" name="intent" value="remind-non-compliant" />
              <input type="hidden" name="termId" value={termId} />
              <Button type="submit">Remind</Button>
            </Form>
          )}
        </div>
      </header>

      {actionData?.error && !editing && (
        <p role="alert" className="rounded-lg bg-destructive/10 px-3 py-2 text-sm text-destructive">
          {actionData.error}
        </p>
      )}
      {actionData?.reminded !== undefined && (
        <p className="rounded-lg bg-os-green/10 px-3 py-2 text-sm text-foreground">
          Reminded {actionData.reminded} member{actionData.reminded === 1 ? "" : "s"}.
        </p>
      )}

      <div className="flex flex-wrap items-center justify-between gap-3">
        <Form method="get" className="w-full max-w-sm">
          <input type="hidden" name="term" value={selected} />
          <SearchInput name="q" defaultValue={data.q} placeholder="Search members" aria-label="Search members" />
        </Form>
        <p className="text-xs text-os-grey">
          Showing {data.shown} of {data.total}
        </p>
      </div>

      {rows.length === 0 ? (
        <EmptyState art="search" title={data.q ? "No matches" : "No members this term"}>
          {data.q ? "Try another name." : "Nobody is on this term's roster yet."}
        </EmptyState>
      ) : (
        <div className={cn(chrome.panel, "overflow-x-auto")}>
          <table className="w-full min-w-[820px] text-sm">
            <thead>
              <tr className="text-left text-[11px] font-semibold uppercase tracking-widest text-os-grey">
                <th className="px-4 py-3">Member</th>
                <th className="px-4 py-3">CE credit</th>
                <th className="px-4 py-3">Workshop attended</th>
                <th className="px-4 py-3">Reflection</th>
                <th className="px-4 py-3">Complete</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {rows.map((r) => {
                const first = r.attended[0];
                const grant = r.grants[0];
                const done = r.state === "auto" || r.state === "override";
                return (
                  <tr key={r.userId}>
                    <td className="px-4 py-3">
                      <span className="flex items-center gap-3">
                        <Avatar name={r.name} photoUrl={r.photoUrl} size="compact" />
                        <span className="font-medium text-foreground">{r.name}</span>
                      </span>
                    </td>
                    <td className="px-4 py-3">
                      <ComplianceStatusPill compliant={r.compliant} />
                    </td>
                    <td className="px-4 py-3">
                      {first ? (
                        <>
                          <p className="font-medium text-foreground">{first.offeringTitle}</p>
                          <p className="text-xs text-os-grey">
                            {TYPE_LABEL[first.offeringType]}
                            {uniqueOfferings(r.attended).length > 1
                              ? ` · +${uniqueOfferings(r.attended).length - 1} more`
                              : ""}
                          </p>
                        </>
                      ) : grant ? (
                        <>
                          <p className="font-medium text-foreground">Granted by admin</p>
                          <p className="text-xs text-os-grey">{grant.reason ?? "No reason given"}</p>
                        </>
                      ) : (
                        <>
                          <p className="font-medium text-foreground">No session yet</p>
                          <p className="text-xs text-os-grey">Attend a workshop or miniseries</p>
                        </>
                      )}
                    </td>
                    <td className="px-4 py-3">
                      {r.reflection ? (
                        <Link
                          to={hrefWith({ view: r.userId, member: null })}
                          preventScrollReset
                          className="inline-flex items-center gap-1.5 rounded-full bg-os-green/15 px-2.5 py-0.5 text-xs font-medium text-os-green hover:bg-os-green/25"
                        >
                          <Check className="h-3.5 w-3.5" />
                          View response
                        </Link>
                      ) : (
                        <Pill size="sm" dot="neutral">
                          Not submitted
                        </Pill>
                      )}
                    </td>
                    <td className="px-4 py-3">
                      <Checkbox
                        tone={r.state === "override" ? "warning" : "success"}
                        checked={done}
                        onChange={() => go({ member: r.userId, view: null })}
                        aria-label={`Edit CE completion for ${r.name}`}
                        shape="square"
                        className="items-center"
                        label={
                          <span
                            className={cn(
                              "text-xs font-semibold",
                              r.state === "auto" && "text-os-green",
                              r.state === "override" && "text-os-amber",
                            )}
                          >
                            {CE_STATE_LABEL[r.state]}
                          </span>
                        }
                      />
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
          <div className="flex items-center justify-between gap-3 border-t border-border px-4 py-3">
            <span className="text-xs text-os-grey">
              {(data.page - 1) * PAGE_SIZE + 1} to {(data.page - 1) * PAGE_SIZE + rows.length} of{" "}
              {data.shown}
            </span>
            {data.pageCount > 1 && (
              <div className="w-24">
                <PagerLinks
                  page={data.page}
                  hasNext={data.page < data.pageCount}
                  hrefFor={(p) => hrefWith({ page: String(p), member: null, view: null })}
                  label="Members pages"
                  endLabel={`Page ${data.page}`}
                />
              </div>
            )}
          </div>
        </div>
      )}

      {editing && termId && (
        <EditCeModal
          key={editing.userId}
          row={editing}
          termId={termId}
          termCode={data.termCode}
          offerings={data.offerings}
          error={actionData?.error}
          onClose={() => go({ member: null })}
        />
      )}
      {viewing?.reflection && <ResponseModal row={viewing} onClose={() => go({ view: null })} />}
    </div>
  );
}
