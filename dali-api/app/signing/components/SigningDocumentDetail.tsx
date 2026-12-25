import type { PageMenuItem } from "~/components/shell/page-menu";
import { useEffect, useMemo, useState } from "react";
import { Button } from "~/components/ui/Button";
import { Pill } from "~/components/ui/Pill";
import { NoVersions, NotInForce } from "./SigningEmptyStates";
import { PersonPicker, type PersonOption } from "~/components/ui/PersonPicker";
import { useOsChrome } from "~/components/os-chrome";
import { Form, Link, useLoaderData, useActionData, useSubmit } from "react-router";
import { Menu, Popover, Select, Tooltip, InfoTip } from "~/components/ui/floating";
import { nextTermCode } from "~/lib/terms.shared";
import {
  Plus,
  Clock,
  ChevronDown,
  User as UserIcon,
  CheckCircle2,
  Circle,
  Zap,
  Archive,
  Undo2,
  Eye,
  PenLine,
  Trash2,
  Send,
} from "lucide-react";
import {
  DocEditor,
  insertSigningField,
  insertVariable,
  insertAdminSignature,
  type DocEditorInstance,
} from "~/components/doc";
import { useConfirmSubmit, useDialog } from "~/components/ui/dialog";
import { pageBarTextButton } from "~/components/shell/page-bar-slot";
import {
  ManagedEditorShell,
  RestoreVersionButton,
} from "~/components/editor/ManagedEditorShell";
import {
  FIELD_LABEL,
  SIGNING_FIELD_TYPES,
  isEmptyBody,
  type SigningFieldType,
} from "~/lib/signing-fields";
import { ALL_SIGNING_VARIABLES } from "~/lib/signing-variables";
import { placeholder } from "~/lib/template-variables";
import { formatDateTime, fullName, UNKNOWN_LABEL } from "~/lib/display";
import { useUserTimeZone } from "~/hooks/useUserTimeZone";
import {
  SCOPE_OPTIONS,
  AUDIENCE_OPTIONS,
  CADENCE_OPTIONS,
  SCOPE_SHORT,
  AUDIENCE_SHORT,
  CADENCE_SHORT,
} from "~/signing/lib/document-config";
import { RESCIND_NOTE_MAX, isMemberScope } from "~/signing/lib/closed";
import { recipientSummary } from "~/signing/lib/recipient-summary";
import type { loader } from "~/signing/routes/core.agreements.$id";

const MEMBER_FIELD_TYPES = SIGNING_FIELD_TYPES.filter(
  (t) => t !== "adminSignatureField",
);

const FIELD_TYPE_TIP: Partial<Record<string, string>> = {
  signatureField: "Member draws or types their signature.",
  dateField: "Auto-fills with the date the member signs.",
  initialField: "Member enters their initials, shorter than a full signature.",
  checkboxField: "Member checks a box to acknowledge a statement.",
  textField: "Member types a short freeform response.",
};

const MENTEE_FIELD_TIP: Partial<Record<string, string>> = {
  signatureField: "Draws or types their signature.",
  dateField: "Auto-fills the countersign date.",
  initialField: "Enters their initials.",
  checkboxField: "Checks a box to acknowledge.",
  textField: "Types a short response.",
};

type PersonResult = { userId: string; name: string; email: string | null };

function SignatoryPicker({ onPick }: { onPick: (p: PersonResult) => void }) {
  const [q, setQ] = useState("");
  const [results, setResults] = useState<PersonResult[]>([]);

  useEffect(() => {
    if (q.trim().length < 2) {
      setResults([]);
      return;
    }
    let cancelled = false;
    const t = setTimeout(async () => {
      try {
        const res = await fetch(`/api/agreements/people?q=${encodeURIComponent(q.trim())}`, {
          credentials: "include",
        });
        const json = (await res.json()) as { results?: PersonResult[] };
        if (!cancelled) setResults(json.results ?? []);
      } catch {
        if (!cancelled) setResults([]);
      }
    }, 250);
    return () => {
      cancelled = true;
      clearTimeout(t);
    };
  }, [q]);

  const people: PersonOption[] = results.map((r) => ({ id: r.userId, name: r.name, secondary: r.email }));

  return (
    <div className="w-72">
      <PersonPicker
        autoFocus
        value={null}
        people={people}
        filterLocally={false}
        onQueryChange={setQ}
        placeholder="Search a signatory by name or email"
        ariaLabel="Search a signatory"
        noMatchesLabel="No members found."
        onChange={(id) => {
          const picked = results.find((r) => r.userId === id);
          if (picked) onPick(picked);
        }}
      />
    </div>
  );
}

export function AdminSignatureButton({ editor }: { editor: DocEditorInstance | null }) {
  return (
    <Popover
      ariaLabel="Supervisor signature"
      trigger={
        <Tooltip
          content="Inserts a pre-signed supervisor counter-signature bound to a named person. Their name is baked into the document at issuance, and the member never fills this field."
          variant="rich"
        >
          <Button variant="secondary" size="sm" disabled={!editor}>
            <PenLine className="size-icon-sm" /> Supervisor signature
          </Button>
        </Tooltip>
      }
    >
      {(close) => (
        <SignatoryPicker
          onPick={(p) => {
            if (editor) {
              editor.focus();
              insertAdminSignature(editor, { userId: p.userId, name: p.name });
            }
            close();
          }}
        />
      )}
    </Popover>
  );
}

function SigningInsertControls({
  editor,
  examples,
  allowMentee,
}: {
  editor: DocEditorInstance | null;
  examples: Record<string, string>;
  allowMentee: boolean;
}) {
  const insertField = (type: SigningFieldType, role: string = "member") => {
    if (!editor) return;
    editor.focus();
    insertSigningField(editor, { type, role });
  };

  const handleVariable = (name: string) => {
    if (!editor || !name) return;
    editor.focus();
    insertVariable(editor, name);
  };

  return (
    <div className="flex flex-wrap items-center gap-1 border-b border-border px-2 py-1.5">
      <span className="text-xs font-medium text-muted-foreground mr-1">Insert:</span>
      {MEMBER_FIELD_TYPES.map((type) => (
        <Tooltip key={type} content={FIELD_TYPE_TIP[type] ?? `Insert ${FIELD_LABEL[type]} field`}>
          <Button
            variant="ghost"
            size="sm"
            disabled={!editor}
            onMouseDown={(e) => {
              e.preventDefault();
              insertField(type);
            }}
          >
            {FIELD_LABEL[type]}
          </Button>
        </Tooltip>
      ))}
      {allowMentee && (
        <Menu
          align="left"
          ariaLabel="Insert mentee field"
          trigger={
            <Tooltip content="Insert a field the mentee fills when they countersign, after their mentor signs.">
              <Button variant="secondary" size="sm" disabled={!editor}>
                + Mentee field
                <ChevronDown className="size-icon-sm" />
              </Button>
            </Tooltip>
          }
        >
          {MEMBER_FIELD_TYPES.map((type) => (
            <Menu.Item key={type} onSelect={() => insertField(type, "mentee")}>
              {FIELD_LABEL[type]}
              {MENTEE_FIELD_TIP[type] ? (
                <span className="ml-2 text-muted-foreground">{MENTEE_FIELD_TIP[type]}</span>
              ) : null}
            </Menu.Item>
          ))}
        </Menu>
      )}
      <AdminSignatureButton editor={editor} />
      <Menu
        align="left"
        ariaLabel="Insert merge variable"
        trigger={
          <Tooltip content="Insert a {{variable}} that resolves at sign time, such as {{term}}, {{name}} or {{today}}.">
            <Button variant="secondary" size="sm" disabled={!editor}>
              + Variable
              <ChevronDown className="size-icon-sm" />
            </Button>
          </Tooltip>
        }
      >
        {ALL_SIGNING_VARIABLES.map((v) => (
          <Menu.Item key={v} onSelect={() => handleVariable(v)}>
            <span className="font-mono">{placeholder(v)}</span>
            {examples[v] ? (
              <span className="ml-2 text-muted-foreground">→ {examples[v]}</span>
            ) : null}
          </Menu.Item>
        ))}
      </Menu>
    </div>
  );
}

export function SigningDocumentDetail() {
  const { document, variablePreview, currentTermCode, activateScopeKey, lockedVersionIds, pendingRecipients, collabToken, collabRoomName, collabUserName, currentUserId } =
    useLoaderData<typeof loader>();
  const actionData = useActionData<{ error?: string }>();
  const tz = useUserTimeZone();
  const confirmSubmit = useConfirmSubmit();
  const submit = useSubmit();
  const dialog = useDialog();
  const liveBindings = document.bindings.filter((b) => !b.rescindedAt);
  const boundCount = liveBindings.length;
  const chrome = useOsChrome();

  const isEditableDraft = (v: { id: string; publishedAt: string | Date | null }) =>
    !v.publishedAt && !lockedVersionIds.includes(v.id);
  const tailDraftEditable = document.versions[0]
    ? isEditableDraft(document.versions[0])
    : false;

  const [selectedVersionId, setSelectedVersionId] = useState<string | null>(
    document.versions[0]?.id ?? null,
  );
  const [isCreating, setIsCreating] = useState(false);
  const [draftName, setDraftName] = useState(document.name);
  const [previewing, setPreviewing] = useState(false);
  const [editorInstance, setEditorInstance] = useState<DocEditorInstance | null>(null);

  // {{term}} resolves to the term the agreement is issued for; per-term agreements usually go out for the upcoming one.
  const termOptions = useMemo(() => {
    if (!currentTermCode) return [] as { value: string; label: string }[];
    const codes: string[] = [];
    let c = currentTermCode;
    for (let i = 0; i < 4; i++) {
      codes.push(c);
      c = nextTermCode(c);
    }
    return codes.map((code) => ({ value: code, label: code }));
  }, [currentTermCode]);
  const [previewTermCode, setPreviewTermCode] = useState(
    currentTermCode
      ? document.cadence === "PerTerm"
        ? nextTermCode(currentTermCode)
        : currentTermCode
      : "",
  );
  const previewVariables = useMemo(
    () => ({
      ...variablePreview,
      term: previewTermCode,
      upcomingTerm: previewTermCode ? nextTermCode(previewTermCode) : "",
    }),
    [variablePreview, previewTermCode],
  );

  const selectedVersion =
    document.versions.find((v) => v.id === selectedVersionId) ?? null;

  const inForceVersionIds = new Set(liveBindings.map((b) => b.version.id));

  const latestVersionBody = document.versions[0]?.body ?? null;

  const startCreate = () => {
    setIsCreating(true);
    setPreviewing(false);
  };

  const collabConfig =
    collabToken && collabRoomName && collabUserName
      ? {
          documentName: collabRoomName,
          token: collabToken,
          userName: collabUserName,
          userId: currentUserId,
          seedContent: latestVersionBody,
        }
      : null;

  const versionSidebar = (
    <>
      <h2 className={chrome.heading}>Versions</h2>
      {document.versions.length === 0 && (
        <p className="text-sm text-muted-foreground">No versions yet.</p>
      )}
      {document.versions.map((v) => {
        const active = v.id === selectedVersionId && !isCreating;
        return (
          <div key={v.id} className="group">
            <button
              type="button"
              onClick={() => {
                setSelectedVersionId(v.id);
                setIsCreating(false);
              }}
              className={`w-full text-left rounded-lg border px-3 py-2 transition ${
                active
                  ? "border-os-accent-ink bg-os-accent-ink/5 text-foreground"
                  : "border-border bg-card hover:bg-muted/40 text-foreground"
              }`}
            >
              <div className="flex items-center justify-between gap-2">
                <span className="font-medium">v{v.versionNumber}</span>
                <div className="flex items-center gap-1.5">
                  {inForceVersionIds.has(v.id) && (
                    <span className="text-xs text-os-accent-ink font-medium inline-flex items-center gap-1">
                      <Zap className="size-icon-sm" /> In force
                    </span>
                  )}
                  {v.publishedAt ? (
                    <span className="text-xs text-os-green inline-flex items-center gap-1">
                      <CheckCircle2 className="size-icon-sm" /> published
                    </span>
                  ) : (
                    <span className="text-xs text-muted-foreground inline-flex items-center gap-1">
                      <Circle className="size-icon-sm" /> draft
                    </span>
                  )}
                </div>
              </div>
              <p className="text-xs text-muted-foreground mt-1 inline-flex items-center gap-1">
                <Clock className="size-icon-sm" />
                {formatDateTime(v.createdAt, tz)}
              </p>
              <p className="text-xs text-muted-foreground inline-flex items-center gap-1 truncate">
                <UserIcon className="size-icon-sm shrink-0" />
                {v.createdBy ? fullName(v.createdBy) || UNKNOWN_LABEL : UNKNOWN_LABEL}
              </p>
            </button>
            {collabConfig && !active && (
              <div className="mt-1 flex justify-end px-1">
                <RestoreVersionButton
                  onRestore={() => {
                    if (editorInstance && v.body) {
                      editorInstance.replaceBlocks(
                        editorInstance.document,
                        v.body as Parameters<typeof editorInstance.replaceBlocks>[1],
                      );
                      setIsCreating(true);
                      setPreviewing(false);
                    }
                  }}
                />
              </div>
            )}
          </div>
        );
      })}
    </>
  );

  async function changeConfig(
    field: "gateScope" | "audience" | "cadence",
    value: string,
  ) {
    if (value === document[field]) return;
    if (boundCount > 0) {
      const ok = await dialog.confirm({
        title: "Re-scope this live agreement?",
        description: `This agreement has ${boundCount} binding${
          boundCount !== 1 ? "s" : ""
        } in force. Changing this takes effect immediately for everyone in the new audience.`,
        confirmLabel: "Change",
      });
      if (!ok) return;
    }
    submit({ intent: "update", [field]: value }, { method: "post" });
  }

  function changeKind(value: string) {
    if (value === (document.kind === "PartnerContract" ? "PartnerContract" : "General")) return;
    submit({ intent: "update", kind: value }, { method: "post" });
  }

  async function changeCountersign(value: string) {
    const next = value === "true";
    if (next === !!document.requiresMenteeCountersign) return;
    if (boundCount > 0) {
      const ok = await dialog.confirm({
        title: next ? "Require mentee countersignatures?" : "Stop requiring countersignatures?",
        description: next
          ? `This agreement has ${boundCount} binding${
              boundCount !== 1 ? "s" : ""
            } in force. Mentees of anyone who has signed will be asked to countersign immediately.`
          : "Mentees will no longer be asked to countersign. Existing countersignatures are kept.",
        confirmLabel: next ? "Require" : "Turn off",
      });
      if (!ok) return;
    }
    submit({ intent: "update", requiresMenteeCountersign: String(next) }, { method: "post" });
  }

  const metaBadges = (
    <>
      <ConfigPill
        label="Enforcement"
        value={SCOPE_SHORT[document.gateScope] ?? document.gateScope}
        selected={document.gateScope}
        options={SCOPE_OPTIONS}
        onSelect={(v) => changeConfig("gateScope", v)}
      />
      <span className="inline-flex items-center gap-1">
        <ConfigPill
          label="Audience"
          value={AUDIENCE_SHORT[document.audience] ?? document.audience}
          selected={document.audience}
          options={AUDIENCE_OPTIONS}
          onSelect={(v) => changeConfig("audience", v)}
        />
        <InfoTip content="Who must sign. New members: first term staffed. Returning members: staffed this term. Mentors: P3 and external mentors. Hiring participants: anyone in an active hiring cycle. Active this term: everyone staffed this term." />
      </span>
      <ConfigPill
        label="Cadence"
        value={CADENCE_SHORT[document.cadence] ?? document.cadence}
        selected={document.cadence}
        options={CADENCE_OPTIONS}
        onSelect={(v) => changeConfig("cadence", v)}
      />
      <span className="inline-flex items-center gap-1">
        <ConfigPill
          label="Type"
          value={document.kind === "PartnerContract" ? "Partner contract template" : "General"}
          selected={document.kind === "PartnerContract" ? "PartnerContract" : "General"}
          options={[
            { value: "General", label: "General" },
            { value: "PartnerContract", label: "Partner contract template" },
          ]}
          onSelect={changeKind}
        />
        <InfoTip content="Partner contract templates can be picked when you send a contract from a partner application." />
      </span>
      {document.audience === "Mentors" && (
        <span className="inline-flex items-center gap-1">
          <ConfigPill
            label="Mentee countersign"
            value={document.requiresMenteeCountersign ? "Required" : "Off"}
            selected={document.requiresMenteeCountersign ? "true" : "false"}
            options={[
              { value: "false", label: "Off" },
              { value: "true", label: "Required (mentees countersign)" },
            ]}
            onSelect={(v) => changeCountersign(v)}
          />
          <InfoTip content="When on, a mentee must countersign this agreement after their mentor signs it. Add a Mentee signature field to the body (Insert row)." />
        </span>
      )}
      <Pill>slug: {document.slug}</Pill>
    </>
  );

  const shownVersion = selectedVersion ?? document.versions[0] ?? null;
  const status = isCreating
    ? "Editing draft"
    : shownVersion
      ? `v${shownVersion.versionNumber} · ${
          inForceVersionIds.has(shownVersion.id) ? "In force" : shownVersion.publishedAt ? "Published" : "Draft"
        }`
      : undefined;

  const replacedBinding = document.bindings.find((b) => b.scopeKey === activateScopeKey);

  async function putInForce(versionId: string) {
    const title = "Put in force and send sign requests?";
    const description = `"${document.name}" will be put in force and a sign request will be sent to ${recipientSummary(pendingRecipients)}.`;
    if (!replacedBinding || replacedBinding.version.id === versionId) {
      const ok = await dialog.confirm({ title, description, confirmLabel: "Send" });
      if (ok) submit({ intent: "activate", versionId }, { method: "post" });
      return;
    }
    const note = await dialog.prompt({
      title,
      description: `${description} It replaces v${replacedBinding.version.versionNumber}, so anyone who signed that version is asked to sign again.`,
      label: "What changed (optional)",
      placeholder: "The stipend amount had a typo.",
      multiline: true,
      confirmLabel: "Send",
      validate: noteError,
    });
    if (note !== null) submit({ intent: "activate", versionId, note }, { method: "post" });
  }

  async function archiveAgreement() {
    const ok = await dialog.confirm({
      title: "Archive this agreement?",
      description:
        "It moves out of the active list and stops accepting signatures. There's no unarchive. Signatures already collected are kept.",
      tone: "destructive",
      confirmLabel: "Archive",
    });
    if (ok) submit({ intent: "archive" }, { method: "post" });
  }

  const headerActions = (
    <>
      {isCreating && (
        <button type="button" onClick={() => setPreviewing((p) => !p)} className={pageBarTextButton(previewing)}>
          <Eye className="size-icon" />
          {previewing ? "Back to editing" : "Preview as signer"}
        </button>
      )}
      {!isCreating && (
        <Button onClick={startCreate}>
          {tailDraftEditable ? <PenLine className="size-icon" /> : <Plus className="size-icon" />}
          {tailDraftEditable ? "Edit draft" : "New version"}
        </Button>
      )}
    </>
  );

  const menuItems: PageMenuItem[] = [
    { group: "end", key: "archive", label: "Archive", icon: Archive, destructive: true, safety: "asks", onSelect: () => void archiveAgreement() },
  ];

  return (
    <ManagedEditorShell
      name={document.name}
      rename={{
        name: draftName,
        renameIntent: "rename",
        renameError: actionData?.error,
        onRename: setDraftName,
      }}
      metaBadges={metaBadges}
      status={status}
      headerActions={headerActions}
      menuItems={menuItems}
      versionSidebar={versionSidebar}
      isDrafting={isCreating}
      footer={<BindingsPanel />}
    >
      <div className={`${chrome.card} ${chrome.panelPad}`}>
        {isCreating ? (
          <Form method="post" className="space-y-4" onSubmit={() => setIsCreating(false)}>
            <input type="hidden" name="intent" value="save-version" />
            <input
              type="hidden"
              name="roles"
              value={document.requiresMenteeCountersign ? "member,mentee" : "member"}
            />
            <div>
              <div className="mb-1 flex items-center justify-between">
                <label className="block text-sm font-medium text-foreground/80">Body</label>
                <div className="flex items-center gap-3 text-xs">
                  {termOptions.length > 0 && (
                    <ConfigPill
                      label="Preview term"
                      value={previewTermCode || "None"}
                      selected={previewTermCode}
                      options={termOptions}
                      onSelect={setPreviewTermCode}
                    />
                  )}
                </div>
              </div>
              {previewing ? (
                <div className="rounded-lg border border-border bg-card p-6">
                  <DocEditor
                    features="agreement"
                    editable={false}
                    initialContent={
                      editorInstance
                        ? editorInstance.document
                        : (selectedVersion?.body ?? [])
                    }
                    signing={{ mode: "view", variables: previewVariables }}
                  />
                  <p className="mt-4 text-xs text-muted-foreground italic">
                    Preview with sample values. {"{{term}}"} resolves to{" "}
                    {previewTermCode || "the selected term"} (the term you issue for) and dates to
                    today. Signature, initials, text and checkbox fields show as labeled
                    placeholders (the date auto-fills) and become fillable for the signer.
                  </p>
                </div>
              ) : (
                <div className="rounded-lg border border-border bg-card">
                  <SigningInsertControls
                    editor={editorInstance}
                    examples={previewVariables}
                    allowMentee={!!document.requiresMenteeCountersign}
                  />
                  {collabConfig ? (
                    <DocEditor
                      features="agreement"
                      signing={{ mode: "author" }}
                      collab={collabConfig}
                      onEditorReady={setEditorInstance}
                      placeholder="Write the agreement. Use the insert controls to place signature, date and checkbox fields and {{term}} variables."
                      className="py-2"
                    />
                  ) : (
                    <p className="px-4 py-6 text-sm text-muted-foreground">
                      The editor is unavailable. Refresh the page to restore your session.
                    </p>
                  )}
                </div>
              )}
            </div>
            {actionData?.error && (
              <p className="text-xs text-destructive">{actionData.error}</p>
            )}
            <div className="flex justify-end gap-2">
              <Button variant="ghost" onClick={() => setIsCreating(false)}>
                Cancel
              </Button>
              <Button type="submit">{tailDraftEditable ? "Save draft" : "Save version"}</Button>
            </div>
          </Form>
        ) : selectedVersion ? (
          <div className="space-y-4">
            <div className="flex items-center justify-between gap-3">
              <p className="text-sm text-muted-foreground">
                v{selectedVersion.versionNumber}
              </p>
              <div className="flex items-center gap-2">
                {!selectedVersion.publishedAt && (
                  <Form method="post">
                    <input type="hidden" name="intent" value="publish" />
                    <input type="hidden" name="versionId" value={selectedVersion.id} />
                    <Button type="submit">
                      <CheckCircle2 className="size-icon" /> Publish
                    </Button>
                  </Form>
                )}
                {selectedVersion.publishedAt && (() => {
                  const alreadyInForce = inForceVersionIds.has(selectedVersion.id);
                  if (alreadyInForce) {
                    return (
                      <>
                        <Tooltip content="This version is already in force. Signatories are tracked in the panel below." variant="rich">
                          <span className="cursor-default select-none">
                            <Pill dot="active">
                              <Zap className="size-icon" /> In force
                            </Pill>
                          </span>
                        </Tooltip>
                        <Form
                          method="post"
                          onSubmit={confirmSubmit({
                            title: "Re-send sign requests to unsigned members?",
                            description: "A sign request will be sent to everyone in the configured audience who has not yet signed this version.",
                            confirmLabel: "Re-send",
                          })}
                        >
                          <input type="hidden" name="intent" value="activate" />
                          <input type="hidden" name="versionId" value={selectedVersion.id} />
                          <Tooltip content="Send a sign request to everyone in the audience who hasn't signed yet. Members who already signed are skipped." variant="rich">
                            <Button type="submit" variant="secondary">
                              <Send className="size-icon" /> Re-send to unsigned
                            </Button>
                          </Tooltip>
                        </Form>
                      </>
                    );
                  }
                  return (
                    <Tooltip content="Put this version in force: send sign requests to everyone in the configured audience and start tracking completion." variant="rich">
                      <Button onClick={() => void putInForce(selectedVersion.id)}>
                        <Zap className="size-icon" /> Put in force
                      </Button>
                    </Tooltip>
                  );
                })()}
                {isEditableDraft(selectedVersion) && (
                  <Form
                    method="post"
                    onSubmit={confirmSubmit({
                      title: "Delete this draft version?",
                      description: "This draft has never been published or signed, so it can be removed.",
                      tone: "destructive",
                      confirmLabel: "Delete",
                    })}
                  >
                    <input type="hidden" name="intent" value="delete-version" />
                    <input type="hidden" name="versionId" value={selectedVersion.id} />
                    <Button type="submit" variant="secondary">
                      <Trash2 className="size-icon" /> Delete
                    </Button>
                  </Form>
                )}
              </div>
            </div>
            <DocEditor
              key={selectedVersion.id}
              features="agreement"
              editable={false}
              initialContent={selectedVersion.body}
              signing={{ mode: "view" }}
            />
            {isEmptyBody(selectedVersion.body) && (
              <p className="text-sm text-muted-foreground">This version has no content.</p>
            )}
          </div>
        ) : (
          <NoVersions />
        )}
      </div>
    </ManagedEditorShell>
  );
}

function ConfigPill({
  label,
  value,
  selected,
  options,
  onSelect,
}: {
  label: string;
  value: string;
  selected: string;
  options: { value: string; label: string }[];
  onSelect: (value: string) => void;
}) {
  return (
    <Select
      value={selected}
      options={options}
      onChange={onSelect}
      ariaLabel={label}
      buttonClassName="gap-1 rounded-full bg-muted/70 px-2.5 py-0.5 text-xs font-medium transition-colors hover:bg-muted" bare
      trigger={
        <>
          <span className="text-muted-foreground">{label}:</span>
          <span className="text-foreground">{value}</span>
          <ChevronDown className="size-icon-sm opacity-60" />
        </>
      }
    />
  );
}

const noteError = (note: string) =>
  note.trim().length > RESCIND_NOTE_MAX ? `Keep it under ${RESCIND_NOTE_MAX} characters.` : null;

export function BindingsPanel() {
  const { document, rosters } = useLoaderData<typeof loader>();
  const actionData = useActionData<{ error?: string }>();
  const chrome = useOsChrome();
  const dialog = useDialog();
  const submit = useSubmit();
  const tz = useUserTimeZone();

  async function rescind(bindingId: string, context: string) {
    const note = await dialog.prompt({
      title: "Rescind this agreement?",
      description: `"${document.name}" (${context}) stops accepting signatures. Everyone who was asked to sign is told it was withdrawn. Signed copies are kept. To fix a typo, you can put a corrected version in force instead.`,
      label: "Reason (optional, included in the message)",
      placeholder: "The stipend amount had a typo.",
      multiline: true,
      tone: "destructive",
      confirmLabel: "Rescind",
      validate: noteError,
    });
    if (note !== null) submit({ intent: "rescind", bindingId, note }, { method: "post" });
  }

  if (document.bindings.length === 0) {
    return (
      <div className={`${chrome.card} ${chrome.panelPad}`}>
        <h3 className={chrome.heading}>In force</h3>
        <NotInForce />
      </div>
    );
  }
  return (
    <div className={`${chrome.card} ${chrome.panelPad} space-y-4`}>
      <h3 className={chrome.heading}>In force and signatories</h3>
      {actionData?.error && <p className="text-xs text-destructive">{actionData.error}</p>}
      {document.bindings.map((b) => {
        const context =
          b.cycle?.name ? `cycle: ${b.cycle.name}` : b.term?.code ? `term: ${b.term.code}` : "app-wide";
        const counterSigners = b.signatures
          .filter((s) => s.roleKey === "supervisor" && s.versionId === b.version.id)
          .map((s) => s.typedName || fullName(s.signer) || UNKNOWN_LABEL);
        const menteeSigs = b.signatures
          .filter((s) => s.roleKey === "mentee" && s.versionId === b.version.id)
          .map((s) => ({ id: s.id, name: fullName(s.signer) || s.typedName || UNKNOWN_LABEL }))
          .sort((a, z) => a.name.localeCompare(z.name));
        const roster = rosters[b.id];
        return (
          <div key={b.id} className="rounded-lg border border-border p-4">
            <div className="flex items-center justify-between gap-3">
              <p className="text-sm font-medium text-foreground">
                {context} · v{b.version.versionNumber}
              </p>
              {b.rescindedAt ? (
                <Pill dot="waiting">Rescinded</Pill>
              ) : isMemberScope(b.scopeKey) && !document.archivedAt ? (
                <Button variant="secondary" size="sm" onClick={() => void rescind(b.id, context)}>
                  <Undo2 className="size-icon-sm" /> Rescind
                </Button>
              ) : null}
            </div>
            {b.rescindedAt && (
              <p className="mt-1 text-xs text-muted-foreground">
                Rescinded {formatDateTime(b.rescindedAt, tz)}
                {b.rescindNote ? `. Reason: ${b.rescindNote}` : ""}
              </p>
            )}
            <p className="mt-2 text-xs text-muted-foreground">
              {counterSigners.length > 0
                ? `Counter-signed by ${counterSigners.join(", ")}`
                : "No admin signature configured"}
              {roster.outstanding !== null
                ? ` · ${roster.signed.length} of ${roster.signed.length + roster.outstanding.length} signed`
                : ` · ${roster.signed.length} signature${roster.signed.length !== 1 ? "s" : ""}`}
            </p>
            {document.requiresMenteeCountersign && (
              <p className="mt-1 text-xs text-muted-foreground">
                Countersigned by {menteeSigs.length} mentee{menteeSigs.length !== 1 ? "s" : ""}
                {menteeSigs.length > 0 ? ": " : ""}
                {menteeSigs.map((s, i) => (
                  <span key={s.id}>
                    {i > 0 ? ", " : ""}
                    <Link
                      to={`/documents/agreement/${document.id}/signature/${s.id}`}
                      className="text-os-accent-ink hover:underline"
                    >
                      {s.name}
                    </Link>
                  </span>
                ))}
              </p>
            )}

            <div className="mt-3 grid gap-3 sm:grid-cols-2">
              <div>
                <p className="text-xs font-semibold text-os-green mb-1">
                  Signed ({roster.signed.length})
                </p>
                <ul className="space-y-0.5 max-h-40 overflow-y-auto">
                  {roster.signed.length === 0 ? (
                    <li className="text-xs text-muted-foreground">No one yet.</li>
                  ) : (
                    roster.signed.map((s) => (
                      <li key={s.signatureId}>
                        <Tooltip content="View signed copy">
                          <Link
                            to={`/documents/agreement/${document.id}/signature/${s.signatureId}`}
                            className="block truncate text-xs text-os-accent-ink hover:underline"
                          >
                            {s.name}
                          </Link>
                        </Tooltip>
                      </li>
                    ))
                  )}
                </ul>
              </div>
              {roster.outstanding !== null && !b.rescindedAt && (
                <div>
                  <p className="text-xs font-semibold text-os-amber mb-1">
                    Outstanding ({roster.outstanding.length})
                  </p>
                  <ul className="space-y-0.5 max-h-40 overflow-y-auto">
                    {roster.outstanding.length === 0 ? (
                      <li className="text-xs text-muted-foreground">Everyone has signed.</li>
                    ) : (
                      roster.outstanding.map((n) => (
                        <li key={n} className="text-xs text-muted-foreground truncate">
                          {n}
                        </li>
                      ))
                    )}
                  </ul>
                </div>
              )}
            </div>
          </div>
        );
      })}
    </div>
  );
}
