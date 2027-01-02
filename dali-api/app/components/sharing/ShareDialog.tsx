import { PersonLabel } from "~/components/ui/PersonPicker";
import { Notice } from "~/components/ui/Notice";
import { useEffect, useRef, useState } from "react";
import { Link2, Folder, User, Users, X } from "lucide-react";
import { Checkbox } from "~/components/ui/Checkbox";
import { Toggle } from "~/components/ui/Toggle";
import { SearchInput } from "~/components/ui/SearchInput";
import { Modal, ModalHeader } from "~/components/Modal";
import { buttonClasses } from "~/components/ui/Button";
import { Select, type SelectOption, InfoTip } from "~/components/ui/floating";
import { useDialog } from "~/components/ui/dialog";
import { modalCardClass } from "~/components/os-chrome";
import { TOUCH_HIT_AREA } from "~/components/ui/touch-target";
import { cn } from "~/lib/cn";
import { audienceLine, AUDIENCE_PERMISSION_LABEL, type Audience, type InheritedScope } from "~/drive/lib/page-audience";
import { inheritedHint, spaceAccessNote, type AccessSources } from "~/drive/lib/access-sources";

// One Share dialog for every document — Project, Lab, EducationOffering and
// personal notes — and for uploaded Drive files. Google Docs' shape: add people,
// a "People with access" list with a per-row role, then a single "General
// access" row. Requests go to /api/pages/:id/share or /api/files/:id/share; the
// link people copy is just the item's URL.

type Permission = "View" | "Comment" | "Edit" | "FullAccess";
type LinkAccess = "Restricted" | "LabMembers" | "SignedIn" | "Partners" | "Public" | "Inherit";
type Effective = { linkAccess: LinkAccess; linkPermission: Permission };
type Option = { id: string; label: string };
type Share = {
  id: string;
  principalType: string;
  principalId: string;
  permission: Permission;
  label: string;
  memberCount?: number;
  /** Set when a meeting's roster put this person on the document; names the meeting. */
  viaMeeting?: { meetingTitle: string } | null;
};
type FileInherited = { kind: "folder" | "project" | "lab"; name: string };
export type ShareTarget =
  | { kind: "page"; id: string; title: string; workspaceType: string }
  | { kind: "file"; id: string; title: string };
type Context = {
  fileInherited: FileInherited | null;
  linkAccess: LinkAccess;
  linkPermission: Permission;
  workspaceType: string;
  kind: string;
  limited: boolean;
  containedItems: number;
  inFolder: boolean;
  folderGeneralAccess: Effective | null;
  effectiveGeneralAccess: Effective | null;
  owner: { id: string; name: string; isYou: boolean } | null;
  partnerVisible: boolean;
  hasActivePartner: boolean;
};

// Full tiers for the per-person dropdown; general access never offers Full.
const PERMISSION_OPTIONS: SelectOption<Permission>[] = [
  { value: "View", label: "Can view", description: "Read only" },
  { value: "Comment", label: "Can comment", description: "Read and comment" },
  { value: "Edit", label: "Can edit", description: "Edit the document" },
  { value: "FullAccess", label: "Full access", description: "Edit and manage sharing" },
];
// A form's roles are about the form, not a document: View fills it, Edit builds
// it and reads responses. There is no commenter.
const FORM_PERMISSION_OPTIONS: SelectOption<Permission>[] = [
  { value: "View", label: "Can fill", description: "Fill out the form" },
  { value: "Edit", label: "Can edit", description: "Edit questions and see responses" },
  { value: "FullAccess", label: "Full access", description: "Edit and manage sharing" },
];
const LINK_PERMISSION_OPTIONS = PERMISSION_OPTIONS.filter((p) => p.value !== "FullAccess");
const FILE_PERMISSION_OPTIONS: SelectOption<Permission>[] = [
  { value: "View", label: "Can view", description: "Open and download" },
  { value: "Comment", label: "Can comment", description: "Open, download and comment" },
  { value: "Edit", label: "Can edit", description: "Upload new versions, rename and delete" },
  { value: "FullAccess", label: "Full access", description: "Edit and manage sharing" },
];
// Files have no signed-out download path, so there is no public option.
const FILE_AUDIENCE_OPTIONS: SelectOption<LinkAccess>[] = [
  { value: "Restricted", label: "Only people you add", description: "Only the people and groups above, and anyone who already has access." },
  { value: "LabMembers", label: "Everyone in the lab", description: "Any lab member can open it." },
];

const AUDIENCE_OPTIONS: SelectOption<LinkAccess>[] = [
  { value: "Restricted", label: "Restricted", description: "Only the people and groups above, and anyone who already has access through the space or a folder." },
  { value: "LabMembers", label: "Anyone in the lab", description: "Any lab member with the link, not partners or applicants." },
  { value: "Public", label: "Anyone with the link", description: "Anyone on the internet can read it without an account." },
];

// Lab docs live on the lab's shared shelf, so the audience wording is the doc's
// primary access control — not a "with the link" caveat. Same LinkAccess values,
// plain-language labels, and a permission tier ("Everyone in the lab" can be set
// to Can view / comment / edit just like a named person).
const LAB_AUDIENCE_OPTIONS: SelectOption<LinkAccess>[] = [
  { value: "Restricted", label: "Only people you add", description: "Only you, the people and groups above, and anyone who already has access through a folder." },
  { value: "LabMembers", label: "Everyone in the lab", description: "Any lab member can open it." },
  { value: "Public", label: "Anyone with the link", description: "Anyone on the internet can read it without an account." },
];

// General access on a form is who may fill it, so every tier is lab wording.
export const FORM_AUDIENCE_OPTIONS: SelectOption<LinkAccess>[] = [
  { value: "Restricted", label: "Only people you add", description: "Only you, the people and groups above, and anyone who already has access through a folder." },
  { value: "LabMembers", label: "Everyone in the lab", description: "Any lab member can fill it." },
  { value: "SignedIn", label: "Anyone signed in", description: "Any account, including applicants and partners." },
  { value: "Partners", label: "Partners", description: "Partner accounts that belong to a partner organization." },
  { value: "Public", label: "Anyone with the link", description: "No account needed." },
];

const LIMITED_FOLDER_NOTE = "Only the people and groups named on that folder can open this.";

const ROLE_VERB: Record<Permission, string> = { View: "view", Comment: "comment", Edit: "edit", FullAccess: "edit" };

function describeEffect(e: Effective | null): string {
  if (!e) return "the folder's setting";
  const verb = ROLE_VERB[e.linkPermission];
  switch (e.linkAccess) {
    case "LabMembers":
      return `everyone in the lab can ${verb}`;
    case "SignedIn":
      return `anyone signed in can ${verb}`;
    case "Partners":
      return `partners can ${verb}`;
    case "Public":
      return "anyone with the link can view";
    default:
      return "only people you add";
  }
}

const itemsLabel = (n: number) => `${n} ${n === 1 ? "item" : "items"}`;

// Map the raw share-route context payload into the dialog's Context shape.
function toContext(c: any, fallbackWorkspaceType: string): Context {
  if (c.file) {
    return {
      linkAccess: c.linkAccess,
      linkPermission: c.linkPermission,
      workspaceType: c.file.workspaceType ?? "Lab",
      kind: "File",
      limited: false,
      containedItems: 0,
      inFolder: !!c.inFolder,
      folderGeneralAccess: c.folderGeneralAccess ?? null,
      effectiveGeneralAccess: c.effectiveGeneralAccess ?? null,
      owner: c.owner ?? null,
      partnerVisible: false,
      hasActivePartner: false,
      fileInherited: c.inheritedAccess ?? null,
    };
  }
  return {
    fileInherited: null,
    linkAccess: c.linkAccess,
    linkPermission: c.linkPermission,
    workspaceType: c.page?.workspaceType ?? fallbackWorkspaceType,
    kind: c.page?.kind ?? "FreeForm",
    limited: !!c.limited,
    containedItems: c.containedItems ?? 0,
    inFolder: !!c.inFolder,
    folderGeneralAccess: c.folderGeneralAccess ?? null,
    effectiveGeneralAccess: c.effectiveGeneralAccess ?? null,
    owner: c.owner ?? null,
    partnerVisible: !!c.partnerVisible,
    hasActivePartner: !!c.hasActivePartner,
  };
}

export function ShareDialog({
  page: pageProp,
  target: targetProp,
  open,
  onClose,
  onChanged,
  fillUrl,
}: {
  /** A page to share. Same as passing `target` with kind "page". */
  page?: { id: string; title: string; workspaceType: string };
  target?: ShareTarget;
  open: boolean;
  onClose: () => void;
  onChanged?: () => void;
  /** A form's fill link (null or absent while unpublished); "Copy link" copies it instead of the page URL. */
  fillUrl?: string | null;
}) {
  const target: ShareTarget = targetProp ?? { kind: "page", ...pageProp! };
  const isFile = target.kind === "file";
  const page = {
    id: target.id,
    title: target.title,
    workspaceType: target.kind === "page" ? target.workspaceType : "Lab",
  };
  const shareUrl = isFile ? `/api/files/${page.id}/share` : `/api/pages/${page.id}/share`;
  const [ctx, setCtx] = useState<Context | null>(null);
  const [shares, setShares] = useState<Share[]>([]);
  const [audience, setAudience] = useState<Audience | null>(null);
  const [inherited, setInherited] = useState<InheritedScope | null>(null);
  const [sources, setSources] = useState<AccessSources | null>(null);
  const [query, setQuery] = useState("");
  const [members, setMembers] = useState<(Option & { photoUrl: string | null })[] | null>(null);
  const [groups, setGroups] = useState<Option[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const searchRef = useRef<HTMLInputElement | null>(null);
  const dialog = useDialog();

  async function post(body: Record<string, string>): Promise<any> {
    const form = new FormData();
    for (const [k, v] of Object.entries(body)) form.append(k, v);
    const res = await fetch(shareUrl, {
      method: "POST",
      body: form,
      credentials: "include",
    });
    return res.json().catch(() => ({}));
  }

  useEffect(() => {
    if (!open) return;
    setError(null);
    setQuery("");
    setCopied(false);
    void post({ intent: "state" }).then((d) => {
      if (d?.error) {
        setError(d.error);
        return;
      }
      if (d.context) {
        setCtx(toContext(d.context, page.workspaceType));
      }
      setShares(d.shares ?? []);
      setAudience(d.audience ?? null);
      setInherited(d.inherited ?? null);
      setSources(d.sources ?? null);
    });
    void post({ intent: "share-options", q: "" }).then((d) => setGroups(d.groups ?? []));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, page.id, isFile]);

  useEffect(() => {
    if (!open) return;
    const q = query.trim();
    if (q.length < 2) {
      setMembers(null);
      return;
    }
    const t = setTimeout(() => {
      void post({ intent: "share-options", q }).then((d) => setMembers(d.members ?? null));
    }, 200);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [query, open]);

  async function run(body: Record<string, string>, after?: () => void) {
    setBusy(true);
    setError(null);
    const res = await post(body);
    setBusy(false);
    if (res?.error) {
      setError(res.error);
      return;
    }
    after?.();
    onChanged?.();
  }

  async function refresh() {
    const d = await post({ intent: "state" });
    if (d.context) {
      setCtx(toContext(d.context, page.workspaceType));
    }
    setShares(d.shares ?? []);
    setAudience(d.audience ?? null);
    setInherited(d.inherited ?? null);
    setSources(d.sources ?? null);
  }

  // Partner sharing is its own audience (the project's partner portal), not the
  // lab/link "General access" — it posts to the existing per-project endpoint.
  async function setPartnerVisible(next: boolean) {
    setBusy(true);
    setError(null);
    const res = await fetch(`/api/pages/${page.id}/partner-visible`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ partnerVisible: next }),
      credentials: "include",
    })
      .then((r) => r.json())
      .catch(() => ({}));
    setBusy(false);
    if (res?.error) {
      setError(res.error);
      return;
    }
    await refresh();
    onChanged?.();
  }

  async function toggleLimit(current: Context) {
    const n = current.containedItems;
    const inside = n > 0 ? ` ${itemsLabel(n)} inside will be affected.` : "";
    const ok = await dialog.confirm(
      current.limited
        ? {
            title: "Remove the limit?",
            description: `Access from the space and from folders above will apply again to this folder.${inside} People listed here keep their access.`,
            confirmLabel: "Remove",
          }
        : {
            title: "Limit access to this folder?",
            description: `Only the people and groups listed above will be able to open it.${inside} General access on items inside will be ignored.`,
            confirmLabel: "Limit",
            tone: "destructive",
          },
    );
    if (!ok) return;
    void run({ intent: "folder-limit", limited: String(!current.limited) }, refresh);
  }

  async function copyLink() {
    const url = isForm
      ? new URL(fillUrl!, window.location.origin).toString()
      : `${window.location.origin}${isFile ? "/documents/file/" : "/documents/"}${page.id}`;
    try {
      await navigator.clipboard.writeText(url);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      setError("Couldn't copy the link. Copy it from the address bar.");
    }
  }

  const alreadyShared = new Set(shares.map((s) => `${s.principalType}:${s.principalId}`));
  const isLab = (ctx?.workspaceType ?? page.workspaceType) === "Lab";
  // Lab docs get plain-language audience labels ("Everyone in the lab" / "Only
  // people you add"); every other workspace keeps the link-centric wording.
  const isForm = ctx?.kind === "Form";
  const audienceOptions = isFile
    ? FILE_AUDIENCE_OPTIONS
    : isForm
      ? FORM_AUDIENCE_OPTIONS
      : isLab
        ? LAB_AUDIENCE_OPTIONS
        : AUDIENCE_OPTIONS;
  const folderEffect = describeEffect(ctx?.folderGeneralAccess ?? ctx?.effectiveGeneralAccess ?? null);
  const sameAsFolder: SelectOption<LinkAccess> = {
    value: "Inherit",
    label: "Same as folder",
    description: `Same as folder: ${folderEffect}`,
  };
  const audienceChoices = (ctx?.inFolder || ctx?.linkAccess === "Inherit") && !isForm ? [sameAsFolder, ...audienceOptions] : audienceOptions;
  const personOptions = isFile ? FILE_PERMISSION_OPTIONS : isForm ? FORM_PERMISSION_OPTIONS : PERMISSION_OPTIONS;
  const noun = isFile ? "file" : isForm ? "form" : "document";
  const created = `Created this ${isFile ? "file" : isForm ? "form" : ctx?.kind === "Folder" ? "folder" : "doc"}`;
  const spaceNote = sources ? spaceAccessNote(sources) : null;
  const generalAccessIgnored = !isFile && (ctx?.limited === true || inherited !== null);

  return (
    <Modal
      open={open}
      onClose={onClose}
      labelledBy="share-dialog-title"
      initialFocusRef={searchRef}
      containerClassName={modalCardClass("medium")}
    >
      <ModalHeader titleId="share-dialog-title" title={`Share “${page.title}”`} onClose={onClose} />

      {error && (
        <Notice tone="danger" className="mb-3">
          {error}
        </Notice>
      )}

      {/* Add people / groups */}
      <div className="flex flex-col gap-2.5 mb-6">
        <SearchInput
          ref={searchRef}
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Add people by name"
          size="sm"
          containerClassName="w-full"
        />
        {members?.length === 0 && <p className="px-2 text-sm text-muted-foreground">No one by that name</p>}
        {members && members.length > 0 && (
          <ul className="flex flex-col gap-0.5 border border-border rounded-md p-1">
            {members.map((m) => {
              const shared = alreadyShared.has(`User:${m.id}`);
              return (
                <li key={m.id}>
                  <button
                    type="button"
                    disabled={busy || shared}
                    onClick={() =>
                      void run(
                        {
                          intent: "share-add",
                          principalType: "User",
                          principalId: m.id,
                          permission: "View",
                        },
                        () => {
                          setQuery("");
                          void refresh();
                        },
                      )
                    }
                    className="w-full text-left px-2 py-1.5 text-sm rounded-md hover:bg-muted/40 disabled:opacity-50 disabled:hover:bg-transparent"
                  >
                    <PersonLabel name={m.label} photoUrl={m.photoUrl} secondary={shared ? "Already added" : null} />
                  </button>
                </li>
              );
            })}
          </ul>
        )}
        {groups.length > 0 && (
          <label className="flex flex-col gap-1.5 text-xs">
            <span className="text-muted-foreground">Or add a group</span>
            <Select
              key={shares.length}
              disabled={busy}
              placeholder="Pick a group…"
              options={groups
                .filter((g) => !alreadyShared.has(`Group:${g.id}`))
                .map((g) => ({ value: g.id, label: g.label }))}
              onChange={(id) => {
                void run(
                  { intent: "share-add", principalType: "Group", principalId: id, permission: "View" },
                  refresh,
                );
              }}
            />
          </label>
        )}
      </div>

      {/* People with access */}
      <div className="flex flex-col gap-2.5 mb-6">
        <h3 className="text-xs font-semibold text-muted-foreground inline-flex items-center gap-1">
          People with access
          <InfoTip content="Individual people or groups who can access this document. View = read-only; Comment = read and add comments; Edit = make changes; Full access = edit and manage sharing." />
        </h3>
        {!isFile && (
          <p className="text-xs text-muted-foreground -mt-1.5">{audience ? audienceLine(audience) : "…"}</p>
        )}
        {isFile && ctx?.fileInherited && (
          <div
            data-testid="share-file-inherited"
            className="flex items-start gap-2.5 rounded-lg border border-border px-3 py-2.5 text-sm"
          >
            <Folder className="size-icon-sm mt-0.5 shrink-0 text-muted-foreground" />
            <span className="min-w-0 flex-1">
              <span className="block truncate text-foreground">
                People with access to {ctx.fileInherited.kind === "folder" ? "folder " : ""}
                {ctx.fileInherited.name}
              </span>
              <span className="block text-xs text-muted-foreground">
                They can already open this file. Sharing here adds people and never removes access.
              </span>
            </span>
          </div>
        )}
        {inherited && (
          <div
            data-testid="share-inherited"
            className="flex items-start gap-2.5 rounded-lg border border-border px-3 py-2.5 text-sm"
          >
            <Folder className="size-icon-sm mt-0.5 shrink-0 text-muted-foreground" />
            <span className="min-w-0 flex-1">
              <span className="block truncate text-foreground">
                Inherited from folder {inherited.title || "Untitled"}
              </span>
              <span className="block text-xs text-muted-foreground">{LIMITED_FOLDER_NOTE}</span>
            </span>
          </div>
        )}
        <ul className="flex flex-col gap-1.5">
          {ctx?.owner && (
            <li className="flex items-center gap-2.5 text-sm px-3 py-2.5 rounded-lg border border-border bg-muted">
              <User className="size-icon-sm text-muted-foreground shrink-0" />
              <span className="flex-1 min-w-0 truncate text-foreground">
                {ctx.owner.name}
                {ctx.owner.isYou && <span className="text-muted-foreground"> (you)</span>}
              </span>
              <span className="text-xs text-muted-foreground">{created}</span>
            </li>
          )}
          {sources?.rows.map((row) => (
            <li
              key={`${row.origin}:${row.key}:${row.folderId ?? ""}`}
              data-testid="share-source"
              className="flex items-center gap-2.5 text-sm px-3 py-2.5 rounded-lg border border-border"
            >
              {row.origin === "folder" ? (
                <Folder className="size-icon-sm text-muted-foreground shrink-0" />
              ) : (
                <Users className="size-icon-sm text-muted-foreground shrink-0" />
              )}
              <span className="flex-1 min-w-0">
                <span className="block truncate text-foreground">{row.label}</span>
                <span className="block truncate text-xs text-muted-foreground">
                  {row.count !== undefined && `${row.count === 1 ? "1 person" : `${row.count} people`} · `}
                  {row.originText}. {inheritedHint(row)}
                </span>
              </span>
              <span className="text-xs text-muted-foreground shrink-0">{AUDIENCE_PERMISSION_LABEL[row.permission === "FullAccess" ? "Edit" : row.permission]}</span>
            </li>
          ))}
          {shares
            .filter(
              (s) => !(ctx?.owner && s.principalType === "User" && s.principalId === ctx.owner.id),
            )
            .map((s) => (
              <li
                key={s.id}
                className="flex items-center gap-2.5 text-sm px-3 py-2.5 rounded-lg border border-border bg-muted"
              >
                {/* A person and a group are different kinds of grant, so they
                    get different marks — one icon for both made a 500-person
                    group read like a single colleague. */}
                {s.principalType === "Group" ? (
                  <Users className="size-icon-sm text-muted-foreground shrink-0" />
                ) : (
                  <User className="size-icon-sm text-muted-foreground shrink-0" />
                )}
                <span className="flex-1 min-w-0">
                  <span className="block truncate text-foreground">{s.label}</span>
                  {s.principalType === "Group" && s.memberCount !== undefined && (
                    <span className="block truncate text-xs text-muted-foreground">
                      {s.memberCount === 1 ? "1 person" : `${s.memberCount} people`}
                    </span>
                  )}
                  {!s.viaMeeting && (
                    <span data-testid="share-direct" className="block truncate text-xs text-muted-foreground">
                      Shared directly
                    </span>
                  )}
                  {s.viaMeeting && (
                    <span
                      data-testid="share-via-meeting"
                      title="Added because they're on the meeting. Uninviting removes it."
                      className="block truncate text-xs text-muted-foreground"
                    >
                      via meeting {s.viaMeeting.meetingTitle}
                    </span>
                  )}
                </span>
                <Select
                  value={s.permission}
                  options={personOptions}
                  align="right"
                  disabled={busy || !!s.viaMeeting}
                  ariaLabel={`Access level for ${s.label}`}
                  onChange={(permission) =>
                    void run(
                      {
                        intent: "share-change",
                        principalType: s.principalType,
                        principalId: s.principalId,
                        permission,
                      },
                      refresh,
                    )
                  }
                />
                {!s.viaMeeting && (
                  <button
                    type="button"
                    disabled={busy}
                    aria-label={`Remove ${s.label}`}
                    onClick={async () => {
                      const ok = await dialog.confirm({
                        title: `Remove ${s.label}?`,
                        description: `They lose the access this ${noun} gave them. You can add them again.`,
                        confirmLabel: "Remove",
                        tone: "destructive",
                      });
                      if (ok) void run({ intent: "share-remove", shareId: s.id }, refresh);
                    }}
                    className={cn("text-muted-foreground hover:text-destructive transition-colors", TOUCH_HIT_AREA)}
                  >
                    <X className="size-icon-sm" />
                  </button>
                )}
              </li>
            ))}
        </ul>
        {spaceNote && (
          <p data-testid="share-space-note" className="text-xs text-muted-foreground">
            {spaceNote}
          </p>
        )}
      </div>

      {/* General access (Google's row): audience + role, plus copy link */}
      {generalAccessIgnored ? (
        <p data-testid="share-general-access-ignored" className="mb-6 pt-1 text-xs text-muted-foreground">
          General access is off inside a limited folder. Only the people and groups above can open this {noun}.
        </p>
      ) : (
      <div className="flex flex-col gap-2.5 mb-6 pt-1">
        <h3 className="text-xs font-semibold text-muted-foreground inline-flex items-center gap-1">
          General access
          <InfoTip content={isFile ? "Controls who can open this file by default. People who already have access through the folder or project keep it." : isForm ? "Controls who can fill out this form. People you add above can fill it, or edit it and see responses." : isLab ? "Controls who can open this document by default. 'Everyone in the lab' makes it accessible to any lab member. 'Only people you add' restricts it to explicit shares above." : "Controls who can open this document via the link. 'Anyone in the lab' means any lab member with the link; 'Anyone with the link' is public read-only."} />
        </h3>
        <div className="flex items-start gap-3 rounded-lg border border-border px-3 py-3">
          <Link2 className="size-icon mt-1 shrink-0 text-muted-foreground" />
          <div className="flex-1 min-w-0 flex flex-col gap-1">
            <Select
              value={ctx?.linkAccess ?? "Restricted"}
              options={audienceChoices}
              disabled={busy || !ctx}
              ariaLabel="General access audience"
              buttonClassName="self-start"
              onChange={async (linkAccess) => {
                // Only confirm when moving to a broader audience; downgrades to
                // Restricted need no confirmation.
                if (linkAccess === "Public") {
                  const ok = await dialog.confirm({
                    title: `Make this ${noun} public?`,
                    description: isForm
                      ? "Anyone with the link will be able to fill it out, no account required. They won't see the responses."
                      : "Anyone on the internet will be able to read it, with no account. They won't be able to edit or comment.",
                    confirmLabel: "Make public",
                    tone: "destructive",
                  });
                  if (!ok) return;
                } else if (
                  linkAccess === "LabMembers" &&
                  !isFile &&
                  (ctx?.workspaceType === "Member" || ctx?.workspaceType === "Project")
                ) {
                  const label = isLab ? "Everyone in the lab" : "Anyone in the lab";
                  const ok = await dialog.confirm({
                    title: `Share with ${label}?`,
                    description: isForm
                      ? "Every lab member will be able to fill out this form."
                      : isLab
                      ? "Every lab member will be able to open this document."
                      : "Any lab member with the link will be able to view this document.",
                    confirmLabel: "Share",
                    tone: "destructive",
                  });
                  if (!ok) return;
                }
                // Public can only be view-only (no identity to attribute writes).
                // "Everyone in the lab" defaults to edit — the historical lab-wide
                // default — but stays adjustable via the role dropdown.
                const linkPermission =
                  linkAccess === "Public" || isForm
                    ? "View"
                    : isFile
                      ? (ctx?.linkPermission ?? "View")
                      : linkAccess === "LabMembers" && isLab
                      ? "Edit"
                      : (ctx?.linkPermission ?? "View");
                void run({ intent: "general-access", linkAccess, linkPermission }, refresh);
              }}
            />
            <span className="text-xs text-muted-foreground">
              {audienceChoices.find((a) => a.value === (ctx?.linkAccess ?? "Restricted"))?.description}
            </span>
          </div>
          {ctx && ctx.linkAccess !== "Restricted" && ctx.linkAccess !== "Inherit" && !isForm && (
            <div className="self-center">
              <Select
                value={ctx.linkAccess === "Public" ? "View" : ctx.linkPermission}
                options={LINK_PERMISSION_OPTIONS}
                align="right"
                disabled={busy || ctx.linkAccess === "Public"}
                ariaLabel="General access role"
                onChange={(linkPermission) =>
                  void run(
                    { intent: "general-access", linkAccess: ctx.linkAccess, linkPermission },
                    refresh,
                  )
                }
              />
            </div>
          )}
        </div>
      </div>
      )}

      {ctx?.kind === "Folder" && (
        <div className="flex flex-col gap-2.5 mb-6 pt-1">
          <Toggle
            checked={ctx.limited}
            disabled={busy}
            onChange={() => void toggleLimit(ctx)}
            label="Limit access"
            description={
              ctx.limited
                ? "Only the people and groups listed above can open this folder and everything inside it."
                : "Anyone with access to this folder, or to a folder above it, can open what is inside. Turn this on to restrict it to the people and groups listed above."
            }
          />
        </div>
      )}

      {/* Partners — a project's partner-portal audience, kept distinct from the
          lab "General access" above (share-with-people vs external org). */}
      {ctx?.workspaceType === "Project" && ctx.hasActivePartner && (
        <div className="flex flex-col gap-2.5 mb-6 pt-1">
          <h3 className="text-xs font-semibold text-muted-foreground inline-flex items-center gap-1">
            Partners
            <InfoTip content="When enabled, partner accounts on this project can view and comment on this document in the partner portal. Lab-internal edits remain invisible to partners." />
          </h3>
          <Checkbox
            className="items-start rounded-lg border border-border px-3 py-2"
            checked={ctx.partnerVisible}
            disabled={busy}
            onChange={(e) => void setPartnerVisible(e.target.checked)}
            label="Visible to partners on this project"
            description="Partner accounts on this project can open and comment on it in the partner portal."
          />
        </div>
      )}

      <div className="flex items-center justify-between pt-2">
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={copyLink}
            disabled={isForm && !fillUrl}
            className={buttonClasses("secondary")}
          >
            {copied ? "Copied!" : "Copy link"}
          </button>
          {isForm && !fillUrl && <span className="text-xs text-muted-foreground">Publish to get a link</span>}
        </div>
        <button type="button" onClick={onClose} className={buttonClasses("primary")}>
          Done
        </button>
      </div>
    </Modal>
  );
}
