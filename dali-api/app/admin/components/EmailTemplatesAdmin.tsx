// Core → Communications → Email templates. One surface for every
// operator-editable email: the templates grouped by registry area on the left,
// the open one's editor, preview and history on the right.

import { formatDateShort } from "~/lib/display";
import { NoResults } from "~/components/ui/empty-state/NoResults";
import { useEffect, useMemo, useRef, useState } from "react";
import { useFetcher, useSearchParams } from "react-router";
import { AlertTriangle, Eye, Send } from "lucide-react";

import { SectionHeading } from "~/components/SectionHeading";
import { Modal, ModalClose, MODAL_TITLE_CLASS } from "~/components/Modal";
import { modalCardClass, useOsChrome } from "~/components/os-chrome";
import { SearchInput } from "~/components/ui/SearchInput";
import { useToast } from "~/components/ui/toast";
import { Pill } from "~/components/ui/Pill";
import { TextInput } from "~/components/ui/TextInput";
import { TextArea } from "~/components/ui/TextArea";
import { SaveBar } from "~/components/ui/SaveBar";
import { useSaveError } from "~/hooks/useSaveError";
import { cn } from "~/lib/cn";
import {
  EMAIL_TEMPLATE_KEYS,
  emailTemplateDef,
  sampleWith,
  type EmailTemplateKey,
  type WhenMissing,
} from "~/email/lib/registry";
import { renderEmail } from "~/lib/email";
import { MailBody } from "~/email/components/MailBody";
import { renderTemplateMailAt } from "~/email/lib/template-mail";
import { extractPlaceholders, TEMPLATE_VARIABLES_REGISTRY } from "~/lib/template-variables";
import { Button, buttonClasses } from "~/components/ui/Button";
import { IconButton } from "~/components/ui/IconButton";

const TITLE_ID = "admin-email-editor-title";

export type AdminEmailRow = {
  key: EmailTemplateKey;
  // The EFFECTIVE copy: the operator's row when there is one, otherwise the
  // registry's own wording. The editor opens pre-filled with this so a change is
  // a change, not a retype.
  subject: string | null;
  body: string | null;
  // Whether a row exists. Drives the badge, not the textarea.
  edited: boolean;
  updatedAt: string | null;
  updatedBy: string | null;
  versionCount: number;
};

export type AdminEmailVersion = {
  id: string;
  versionNumber: number;
  subject: string;
  body: string;
  createdAt: string;
  author: string;
};

// What an unedited template's status means, which differs per key: absence is
// the operator's answer for some and merely "untouched" for others.
function uneditedLabel(when: WhenMissing): string {
  switch (when) {
    case "skip":
      return "Nothing sends for this yet";
    case "error":
      return "Not written yet. Releasing is blocked until it is";
    case "default":
      return "Using the built-in wording";
  }
}

// Soft lint, carried over from the hiring editor: a warning never blocks a save.
// `unknown` catches typos like {{firstname}}; `unfilled` catches a real variable
// this key's call site never populates, which would ship as literal text.
function lint(text: string, allowed: readonly string[]) {
  const known = new Set(Object.keys(TEMPLATE_VARIABLES_REGISTRY));
  const used = new Set(extractPlaceholders(text));
  return {
    unknown: [...used].filter((t) => !known.has(t)),
    unfilled: [...used].filter((t) => known.has(t) && !allowed.includes(t)),
  };
}

type TemplateSaveResult = { saved?: true; rolledBack?: true; testSent?: true; error?: string };

/** Sends the open template's changes. It lives above TemplatePanel, which remounts when the stored copy changes. */
function useTemplateSave(templateKey: EmailTemplateKey, onSaved?: () => void) {
  const toast = useToast();
  const fetcher = useFetcher<TemplateSaveResult>({ key: `email-template:${templateKey}` });
  const handled = useRef<unknown>(null);
  useEffect(() => {
    const d = fetcher.data;
    if (fetcher.state !== "idle" || !d || handled.current === d) return;
    handled.current = d;
    if (d.testSent) toast.success("Test sent to your DALI email");
    else if (d.rolledBack) toast.success("Version restored");
    else if (d.saved) {
      toast.success("Saved. Every send uses it from now on");
      onSaved?.();
    }
  }, [fetcher.state, fetcher.data, toast, onSaved]);
  return fetcher;
}

export function EmailTemplatesAdmin({
  rows,
  versions,
  openKey,
}: {
  rows: AdminEmailRow[];
  versions: AdminEmailVersion[];
  openKey: EmailTemplateKey;
}) {
  const [query, setQuery] = useState("");
  const [, setSearchParams] = useSearchParams();
  const byKey = useMemo(() => new Map(rows.map((r) => [r.key, r])), [rows]);
  const areas = useMemo(() => groupByArea(query, byKey), [query, byKey]);
  const row = byKey.get(openKey) ?? null;
  const fetcher = useTemplateSave(openKey);

  return (
    <div className="grid gap-6 lg:grid-cols-[280px_minmax(0,1fr)]">
      <nav
        aria-label="Email templates"
        className="flex max-h-[60vh] flex-col gap-3 lg:sticky lg:top-6 lg:max-h-[calc(100dvh-8rem)] lg:self-start"
      >
        <SearchInput value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search emails" />
        <div className="-mr-2 flex min-h-0 flex-1 flex-col gap-5 overflow-y-auto pr-2">
        {areas.length === 0 && <NoResults title="No emails match" onClear={() => setQuery("")} />}
        {areas.map(({ area, keys }) => (
          <div key={area} className="flex flex-col gap-1">
            <h2 className="px-3 text-xs font-semibold text-os-muted">{area}</h2>
            {keys.map((key) => {
              const active = key === openKey;
              const r = byKey.get(key);
              return (
                <button
                  key={key}
                  type="button"
                  aria-current={active ? "true" : undefined}
                  onClick={() => setSearchParams({ key }, { replace: true, preventScrollReset: true })}
                  className={cn(
                    "flex items-center justify-between gap-2 rounded-os-item px-3 py-2 text-left text-sm transition-colors",
                    active ? "bg-muted font-semibold text-foreground" : "text-muted-foreground hover:bg-os-hover hover:text-foreground",
                  )}
                >
                  <span className="min-w-0 truncate">{emailTemplateDef(key).label}</span>
                  {r?.edited ? (
                    <span className={cn("shrink-0 text-xs", active ? "text-foreground" : "text-os-muted")}>Edited</span>
                  ) : emailTemplateDef(key).whenMissing !== "default" ? (
                    <AlertTriangle className={cn("size-icon-sm shrink-0", active ? "text-foreground" : "text-os-amber")} aria-label="Not written yet" />
                  ) : null}
                </button>
              );
            })}
          </div>
        ))}
        </div>
      </nav>

      <TemplatePanel
        // Reseeds the fields when another template opens or a restore swaps the copy.
        key={`${openKey}:${row?.updatedAt ?? "unedited"}`}
        templateKey={openKey}
        row={row}
        versions={versions}
        fetcher={fetcher}
      />
    </div>
  );
}

function groupByArea(query: string, byKey: Map<EmailTemplateKey, AdminEmailRow>) {
  const q = query.trim().toLowerCase();
  const out: { area: string; keys: EmailTemplateKey[] }[] = [];
  for (const key of EMAIL_TEMPLATE_KEYS) {
    const def = emailTemplateDef(key);
    if (
      q &&
      !def.label.toLowerCase().includes(q) &&
      !def.area.toLowerCase().includes(q) &&
      !(byKey.get(key)?.subject ?? "").toLowerCase().includes(q)
    ) {
      continue;
    }
    const bucket = out.find((b) => b.area === def.area);
    if (bucket) bucket.keys.push(key);
    else out.push({ area: def.area, keys: [key] });
  }
  return out;
}

function TemplatePanel({
  templateKey,
  row,
  versions,
  fetcher,
  onClose,
  sample,
}: {
  templateKey: EmailTemplateKey;
  row: AdminEmailRow | null;
  versions: AdminEmailVersion[];
  fetcher: ReturnType<typeof useTemplateSave>;
  onClose?: () => void;
  sample?: Record<string, string>;
}) {
  const os = useOsChrome();
  const toast = useToast();
  const def = emailTemplateDef(templateKey);
  const [viewingId, setViewingId] = useState<string | null>(null);
  const viewing = versions.find((v) => v.id === viewingId) ?? null;
  const previewRef = useRef<HTMLElement>(null);
  const [dataAtMount] = useState(fetcher.data);
  const refused = fetcher.data === dataAtMount ? null : (fetcher.data?.error ?? null);
  const bodyRef = useRef<HTMLTextAreaElement>(null);
  const [subject, setSubject] = useState(row?.subject ?? "");
  const [body, setBody] = useState(row?.body ?? "");
  const dirty = subject !== (row?.subject ?? "") || body !== (row?.body ?? "");
  const busy = fetcher.state !== "idle";
  const [saveError, clearError] = useSaveError(refused, busy);

  const warnings = useMemo(() => lint(`${subject}\n${body}`, def.variables), [subject, body, def.variables]);
  const sampleJson = sample ? JSON.stringify(sample) : "";
  const preview = useMemo(
    () =>
      renderTemplateMailAt(
        typeof window === "undefined" ? "" : window.location.origin,
        templateKey,
        renderEmail(
          viewing ?? { subject, body },
          sampleWith(templateKey, sampleJson ? JSON.parse(sampleJson) : null) as never,
        ),
      ),
    [viewing, subject, body, templateKey, sampleJson],
  );

  const view = (id: string | null) => {
    setViewingId(id);
    if (id) previewRef.current?.scrollIntoView?.({ behavior: "smooth", block: "start" });
  };

  const restoreForm = (v: AdminEmailVersion, label: string) => (
    <fetcher.Form method="post" action={EDITOR_ROUTE}>
      <input type="hidden" name="intent" value="rollback" />
      <input type="hidden" name="key" value={templateKey} />
      <input type="hidden" name="versionId" value={v.id} />
      <input type="hidden" name="stay" value="1" />
      <button type="submit" className={buttonClasses("secondary")} disabled={busy}>
        {label}
      </button>
    </fetcher.Form>
  );

  const shownRefusal = useRef<unknown>(null);
  useEffect(() => {
    if (fetcher.state !== "idle" || !refused || shownRefusal.current === fetcher.data) return;
    shownRefusal.current = fetcher.data;
    if (onClose || !dirty) toast.error(refused);
  }, [fetcher.state, fetcher.data, refused, toast, onClose]);

  const submit = (intent: "save" | "send-test") =>
    fetcher.submit(
      { intent, key: templateKey, subject, body, stay: "1", ...(sampleJson && { sample: sampleJson }) },
      { method: "post", action: EDITOR_ROUTE },
    );

  const insert = (v: string) => {
    const token = `{{${v}}}`;
    const el = bodyRef.current;
    if (!el) return setBody((b) => b + token);
    const { selectionStart: a, selectionEnd: z } = el;
    setBody((b) => b.slice(0, a) + token + b.slice(z));
    requestAnimationFrame(() => {
      el.focus();
      el.setSelectionRange(a + token.length, a + token.length);
    });
  };

  const unwritten = !row?.edited && def.whenMissing !== "default";

  return (
    <div className="flex min-w-0 flex-col gap-6">
      <section
        className={cn(onClose ? "" : cn(os.panel, os.panelPad), os.formClass, "flex flex-col gap-5")}
        aria-label={`${def.label} template`}
      >
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <h2 id={onClose ? TITLE_ID : undefined} className={onClose ? MODAL_TITLE_CLASS : os.sectionTitle}>
                {def.label}
              </h2>
              <Pill>{def.area}</Pill>
            </div>
            <p className="mt-1 text-sm text-muted-foreground">{def.description}</p>
          </div>
          <div className="flex gap-2">
            <Button
              variant="secondary"
              disabled={busy}
              disabledReason={!subject.trim() && !body.trim() ? "Write a subject or body to send a test" : undefined}
              onClick={() => submit("send-test")}
            >
              <Send className={os.actionIcon} /> Send test
            </Button>
            {onClose && (
              <>
                <Button disabled={busy || !dirty} onClick={() => submit("save")}>
                  Save
                </Button>
                <ModalClose onClose={onClose} />
              </>
            )}
          </div>
        </div>

        {(unwritten || !row?.edited) && (
          <p className={cn("flex items-center gap-2 text-sm", unwritten ? "text-os-amber" : "text-os-muted")}>
            {unwritten && <AlertTriangle className="size-icon shrink-0" />}
            {uneditedLabel(def.whenMissing)}
          </p>
        )}

        <label className={os.fieldLabel}>
          Subject
          <TextInput value={subject} onChange={(e) => setSubject(e.target.value)} />
        </label>
        <label className={os.fieldLabel}>
          Body
          <TextArea ref={bodyRef} rows={12} mono className="leading-relaxed" value={body} onChange={(e) => setBody(e.target.value)} />
        </label>
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-xs text-os-muted">Insert</span>
          {def.variables.map((v) => (
            <Button key={v} variant="secondary" size="sm" className="font-mono" onClick={() => insert(v)}>
              {`{{${v}}}`}
            </Button>
          ))}
        </div>
        <p className="text-xs text-os-muted">Leave both fields empty to turn this email off. Sends as {def.purpose}.</p>
        {warnings.unknown.length > 0 && (
          <p className="text-xs text-os-amber">
            Not a known variable: {warnings.unknown.map((t) => `{{${t}}}`).join(", ")}. These go out as plain text, and
            names are case-sensitive.
          </p>
        )}
        {warnings.unfilled.length > 0 && (
          <p className="text-xs text-os-amber">
            Never filled for this email: {warnings.unfilled.map((t) => `{{${t}}}`).join(", ")}.
          </p>
        )}
      </section>
      {!onClose && (
          <SaveBar
            dirty={dirty}
            saving={busy}
            error={saveError}
            leaveOn={["key"]}
            changed={[def.label]}
            onDiscard={() => {
              clearError();
              setSubject(row?.subject ?? "");
              setBody(row?.body ?? "");
            }}
            onSave={() => submit("save")}
          />
      )}

      <section ref={previewRef} className="flex scroll-mt-6 flex-col gap-3" aria-label="Preview">
        <SectionHeading title={sample ? "Preview with this cycle's dates and sample values" : "Preview with sample values"} />
        {viewing && (
          <div
            role="status"
            className="flex flex-wrap items-center justify-between gap-3 rounded-os-item bg-popover px-4 py-2.5 border border-border"
          >
            <p className="min-w-0 text-sm text-foreground">
              Showing v{viewing.versionNumber}{" "}
              <span className="text-os-muted">
                by {viewing.author}, {formatDate(viewing.createdAt)}
              </span>
            </p>
            <div className="flex gap-2">
              <button type="button" className={buttonClasses("secondary")} onClick={() => view(null)}>
                Back to current
              </button>
              {restoreForm(viewing, "Restore this version")}
            </div>
          </div>
        )}
        <p className="text-sm text-muted-foreground">
          Subject: <span className="font-semibold text-foreground">{preview.subject}</span>
        </p>
        <MailBody html={preview.html} text={preview.text} />
      </section>

      <section className="flex flex-col gap-3" aria-label="Version history">
        <SectionHeading title="Version history" />
        <ol className={os.panel}>
          {versions.map((v, i) => {
            const current = i === 0 && !!row?.edited;
            const shown = v.id === viewingId;
            return (
              <li
                key={v.id}
                className={cn(
                  "flex items-center gap-4 px-6 py-3",
                  i > 0 && "border-t border-border",
                  shown && "bg-os-hover",
                )}
              >
                <span className="w-8 text-sm tabular-nums text-os-muted">v{v.versionNumber}</span>
                <span className="min-w-0 flex-1 truncate text-sm text-foreground">
                  {v.author}, <span className="text-os-muted">{formatDate(v.createdAt)}</span>
                </span>
                {current ? (
                  <span className="text-xs text-os-muted">Current</span>
                ) : (
                  <div className="flex items-center gap-2">
                    <IconButton
                      label={`Preview v${v.versionNumber}`}
                      tooltip={shown ? "Back to current" : "Preview this version"}
                      icon={Eye}
                      size="md"
                      aria-pressed={shown}
                      onClick={() => view(shown ? null : v.id)}
                    />
                    {restoreForm(v, "Restore")}
                  </div>
                )}
              </li>
            );
          })}
          {versions.length === 0 && (
            <li className="px-6 py-10 text-center text-sm text-os-muted">No saved versions yet.</li>
          )}
        </ol>
      </section>
    </div>
  );
}

const EDITOR_ROUTE = "/core/communications/email";

function formatDate(iso: string) {
  return formatDateShort(iso);
}

// The same editor, opened over whatever page the email is used on (a hiring
// cycle's Setup tab) so editing it doesn't mean leaving that page. It reads and
// writes through the Core email route, so that route's Core-only check and its
// one save path still govern.
export function EmailEditorModal({
  templateKey,
  onClose,
  sample,
}: {
  templateKey: EmailTemplateKey;
  onClose: () => void;
  sample?: Record<string, string>;
}) {
  const loader = useFetcher<{ rows: AdminEmailRow[]; versions: AdminEmailVersion[] }>();
  useEffect(() => {
    loader.load(`${EDITOR_ROUTE}?key=${encodeURIComponent(templateKey)}`);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [templateKey]);
  const fetcher = useTemplateSave(templateKey, onClose);
  if (!loader.data) return null;
  const row = loader.data.rows.find((r) => r.key === templateKey) ?? null;
  return (
    <Modal open onClose={onClose} labelledBy={TITLE_ID} containerClassName={modalCardClass("wide")}>
      <TemplatePanel
        key={row?.updatedAt ?? "unedited"}
        templateKey={templateKey}
        row={row}
        versions={loader.data.versions}
        fetcher={fetcher}
        onClose={onClose}
        sample={sample}
      />
    </Modal>
  );
}
