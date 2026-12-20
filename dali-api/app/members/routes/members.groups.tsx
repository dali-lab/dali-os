import { useMemo, useState } from "react";
import { Link, redirect, useLoaderData, useFetcher } from "react-router";
import { MultiSelect, Tooltip } from "~/components/ui/floating";
import type { Route } from "./+types/members.groups";
import { prisma } from "~/lib/db.server";
import {
  addGroupMember,
  createGroup,
  deleteGroup,
  removeGroupMember,
  setGroupArchived,
} from "~/members/lib/group-definitions.server";
import { listAllGroups } from "~/lib/groups.server";
import { requireAuth, forbidden } from "~/lib/auth";
import { redirectToLogin } from "~/lib/login-next";
import { currentTermMemberWhere, isCore, isCurrentMember } from "~/lib/roles";
import { canEditGroup } from "~/members/lib/group-access";
import { MEMBER_LIST_ORDER_BY } from "~/lib/prisma-shapes";
import { resolvePhotoUrl } from "~/lib/photo";
import { deriveCoreTitles } from "~/lib/core-titles";
import { Modal, ModalHeader } from "~/components/Modal";
import { GroupsBulkBar } from "~/members/components/GroupsBulkBar";
import { Checkbox } from "~/components/ui/Checkbox";
import { GroupActionsMenu } from "~/members/components/GroupActionsMenu";
import { useConfirmSubmit } from "~/components/ui/dialog";
import { cn } from "~/lib/cn";
import { GroupRoster, type MemberCardData } from "~/members/components/GroupRoster";
import {
  Users,
  Plus,
  Trash2,
  X,
  ChevronRight,
  ChevronDown,
  Archive,
  ArchiveRestore,
  ExternalLink,
} from "lucide-react";
import { Button } from "~/components/ui/Button";
import { EmptyState } from "~/components/ui/empty-state/EmptyState";
import { Radio } from "~/components/ui/Radio";
import { SearchInput } from "~/components/ui/SearchInput";
import { Segmented } from "~/components/ui/Segmented";
import {
  GROUP_KIND_ORDER,
  GROUP_KIND_LABELS,
  groupKind,
  isEmptyAutoGroup,
} from "~/lib/group-kind";
import { modalCardClass } from "~/components/os-chrome";
import { TextInput } from "~/components/ui/TextInput";

export const meta: Route.MetaFunction = () => [{ title: "Groups · Members · DALI OS" }];

type GroupRow = {
  id: string;
  name: string;
  type: "Static" | "Dynamic";
  systemKey: string | null;
  memberIds: string[];
  createdById: string | null;
  archived: boolean;
  // True when archived because someone clicked Archive (vs. term auto-archive).
  manuallyArchived: boolean;
  boundTermCodes: string[];
  // Directory URL that filters the People list to this group's membership,
  // for project/domain/term auto groups. Null for custom groups and for
  // lab-wide/offering system groups, which have no matching directory filter.
  directoryHref: string | null;
};

// A member as shown on an expanded group card: enough to render a profile-style
// card (photo, name, role pills) and link to the member's page. `isCurrentMember`
// distinguishes pickable users (current-term lab members) from alumni who only
// appear here because they're still listed in an existing group.

type TermOption = { id: string; code: string };

export async function loader({ request }: Route.LoaderArgs) {
  const auth = await requireAuth(request);
  if (!auth.ok) return redirectToLogin(request);
  if (!(await isCurrentMember(auth.user.sub, request))) return redirect("/members");
  const canManage = await isCore(auth.user.sub, request);

  // Picker pool is current-term lab members only (no applicants, no alumni).
  // We still need to render alumni who already exist in a group's memberIds,
  // so the display pool is (current-term ∪ users referenced by any group).
  const memberWhere = await currentTermMemberWhere();
  const [visible, currentMemberRows, terms] = await Promise.all([
    listAllGroups(),
    prisma.user.findMany({ where: memberWhere, select: { id: true } }),
    prisma.term.findMany({
      orderBy: { sortKey: "desc" },
      select: { id: true, code: true },
    }),
  ]);

  const currentIds = new Set(currentMemberRows.map((u) => u.id));
  const referencedIds = new Set<string>();
  for (const g of visible) for (const id of g.memberIds) referencedIds.add(id);
  const displayIds = Array.from(new Set([...currentIds, ...referencedIds]));

  const users = await prisma.user.findMany({
    where: { id: { in: displayIds } },
    select: {
      id: true,
      firstName: true,
      lastName: true,
      daliEmail: true,
      photoUrl: true,
      coreAssignments: { select: { leadTitle: true } },
      domainEligibilities: {
        select: { level: true, domain: { select: { displayName: true } } },
      },
    },
    orderBy: MEMBER_LIST_ORDER_BY,
  });

  const termCodeById = new Map(terms.map((t) => [t.id, t.code]));

  const members: MemberCardData[] = await Promise.all(
    users.map(async (u) => ({
      id: u.id,
      firstName: u.firstName,
      lastName: u.lastName,
      daliEmail: u.daliEmail,
      photoUrl: await resolvePhotoUrl(u.photoUrl),
      coreTitles: deriveCoreTitles(u.coreAssignments),
      domainRoles: u.domainEligibilities.map((e) => ({
        domainName: e.domain.displayName,
        level: e.level,
      })),
      isCurrentMember: currentIds.has(u.id),
    })),
  );

  const groups: GroupRow[] = visible.map((g) => ({
    id: g.id,
    name: g.name,
    type: g.type,
    systemKey: g.systemKey,
    memberIds: g.memberIds,
    createdById: g.createdById,
    archived: g.archived,
    manuallyArchived: g.archivedAt !== null,
    boundTermCodes: g.boundTermIds
      .map((id) => termCodeById.get(id))
      .filter((c): c is string => !!c),
    directoryHref: directoryHrefForSystemKey(g.systemKey),
  }));

  return { groups, members, terms, canManage, viewerId: auth.user.sub };
}

// project:<id> / domain:<id> / term:<id> system groups mirror a People
// directory filter 1:1, so the card links there instead of duplicating its
// member list. Lab-wide (core/hiring/alumni) and offering groups have no
// matching directory filter.
export function directoryHrefForSystemKey(systemKey: string | null): string | null {
  if (!systemKey) return null;
  const [prefix, id] = systemKey.split(":", 2);
  if (!id) return null;
  if (prefix === "project") return `/members?project=${id}`;
  if (prefix === "domain") return `/members?domain=${id}`;
  if (prefix === "term") return `/members?term=${id}`;
  return null;
}

export async function action({ request }: Route.ActionArgs) {
  const auth = await requireAuth(request);
  if (!auth.ok) return auth.response;
  if (!(await isCurrentMember(auth.user.sub, request))) return forbidden(request);
  const viewer = { userId: auth.user.sub, manageAll: await isCore(auth.user.sub, request) };

  const formData = await request.formData();
  const intent = String(formData.get("intent") ?? "");

  if (intent === "create-group") {
    const name = String(formData.get("name") ?? "").trim();
    const memberIds = parseIdList(formData.get("memberIds"));
    const boundTermIds = parseIdList(formData.get("boundTermIds"));
    if (!name) return Response.json({ error: "Name is required" }, { status: 400 });
    if (memberIds.length === 0)
      return Response.json({ error: "At least one member is required" }, { status: 400 });
    // Only keep term ids that actually exist, so a stale form can't bind a
    // group to a deleted term (which would make its archive state undefined).
    const validTermIds =
      boundTermIds.length === 0
        ? []
        : (
            await prisma.term.findMany({
              where: { id: { in: boundTermIds } },
              select: { id: true },
            })
          ).map((t) => t.id);
    await createGroup({
      name,
      staticMemberIds: memberIds,
      boundTermIds: validTermIds,
      actorId: auth.user.sub,
      request,
    });
    return null;
  }

  if (intent === "delete-group") {
    const groupId = String(formData.get("groupId") ?? "");
    if (!groupId) return Response.json({ error: "groupId is required" }, { status: 400 });
    const group = await prisma.groupDefinition.findUnique({ where: { id: groupId } });
    if (!group) return Response.json({ error: "Group not found" }, { status: 404 });
    if (group.systemKey)
      return Response.json({ error: "System-managed groups cannot be deleted" }, { status: 400 });
    if (!canEditGroup(group, viewer)) return forbidden(request);
    await deleteGroup({ groupId, name: group.name, actorId: auth.user.sub, request });
    return null;
  }

  if (intent === "archive-group" || intent === "unarchive-group") {
    const groupId = String(formData.get("groupId") ?? "");
    const group = await prisma.groupDefinition.findUnique({ where: { id: groupId } });
    if (!group) return Response.json({ error: "Group not found" }, { status: 404 });
    if (group.systemKey)
      return Response.json({ error: "System-managed groups cannot be archived" }, { status: 400 });
    if (!canEditGroup(group, viewer)) return forbidden(request);
    const archived = intent === "archive-group";
    await setGroupArchived({ groupId, archived, actorId: auth.user.sub, request });
    return null;
  }

  if (intent === "remove-member") {
    const groupId = String(formData.get("groupId") ?? "");
    const userId = String(formData.get("userId") ?? "");
    const group = await prisma.groupDefinition.findUnique({ where: { id: groupId } });
    if (!group) return Response.json({ error: "Group not found" }, { status: 404 });
    if (group.type !== "Static")
      return Response.json({ error: "Dynamic groups update automatically from assignments" }, { status: 400 });
    if (!canEditGroup(group, viewer)) return forbidden(request);
    const next = group.staticMemberIds.filter((id) => id !== userId);
    if (next.length === 0)
      return Response.json({ error: "Cannot remove last member; delete the group instead" }, { status: 400 });
    if (next.length === group.staticMemberIds.length) return null;
    await removeGroupMember({
      groupId,
      memberId: userId,
      staticMemberIds: group.staticMemberIds,
      actorId: auth.user.sub,
      request,
    });
    return null;
  }

  if (intent === "add-member") {
    const groupId = String(formData.get("groupId") ?? "");
    const userId = String(formData.get("userId") ?? "");
    const group = await prisma.groupDefinition.findUnique({ where: { id: groupId } });
    if (!group) return Response.json({ error: "Group not found" }, { status: 404 });
    if (group.type !== "Static")
      return Response.json({ error: "Dynamic groups update automatically from assignments" }, { status: 400 });
    if (!canEditGroup(group, viewer)) return forbidden(request);
    if (group.staticMemberIds.includes(userId)) return null;
    await addGroupMember({
      groupId,
      memberId: userId,
      staticMemberIds: group.staticMemberIds,
      actorId: auth.user.sub,
      request,
    });
    return null;
  }

  return Response.json({ error: "Unknown intent" }, { status: 400 });
}

function parseIdList(value: FormDataEntryValue | null): string[] {
  return String(value ?? "")
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);
}

function memberLabel(m: MemberCardData) {
  const name = `${m.firstName} ${m.lastName}`.trim();
  return name || m.daliEmail || m.id;
}

type StatusFilter = "active" | "archived" | "all";

export default function AdminConsoleGroups() {
  const { groups, members, terms, canManage, viewerId } = useLoaderData<typeof loader>();
  const membersById = useMemo(
    () => new Map(members.map((m) => [m.id, m])),
    [members],
  );
  const [creating, setCreating] = useState(false);
  const [query, setQuery] = useState("");
  const [status, setStatus] = useState<StatusFilter>("active");
  const [selectedGroupIds, setSelectedGroupIds] = useState<Set<string>>(() => new Set());
  const toggleGroup = (id: string) =>
    setSelectedGroupIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  const selectedGroups = groups.filter((g: GroupRow) => selectedGroupIds.has(g.id));
  const selectedMemberIds = [...new Set(selectedGroups.flatMap((g: GroupRow) => g.memberIds))];

  const q = query.trim().toLowerCase();
  const visibleGroups = groups.filter((g: GroupRow) => {
    if (status === "active" && g.archived) return false;
    if (status === "archived" && !g.archived) return false;
    if (q && !g.name.toLowerCase().includes(q)) return false;
    if (isEmptyAutoGroup(g)) return false;
    return true;
  });

  return (
    <div className="space-y-6">
      <h1 className="sr-only">Groups</h1>

      <div className="flex flex-wrap items-center gap-2">
        {groups.length > 0 && (
          <>
            <StatusTabs status={status} onChange={setStatus} />
            <SearchInput
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              aria-label="Search groups by name"
              placeholder="Search groups by name"
              containerClassName="flex-1 min-w-[12rem] max-w-[420px]"
            />
          </>
        )}
        <div className="ml-auto flex items-center gap-3">
          {groups.length > 0 && (
            <span role="status" className="text-xs text-muted-foreground">
              {visibleGroups.length} {visibleGroups.length === 1 ? "group" : "groups"}
              {visibleGroups.length !== groups.length ? ` of ${groups.length}` : ""}
            </span>
          )}
          <button
            type="button"
            onClick={() => setCreating(true)}
            className="os-add-btn h-9"
          >
            <Plus className="h-4 w-4" strokeWidth={3} aria-hidden />
            New group
          </button>
        </div>
      </div>

      <div className="space-y-5">
        {groups.length === 0 && (
          <EmptyState
            art="huddle"
            title="No groups yet"
            actions={<Button onClick={() => setCreating(true)}>New group</Button>}
          >
            Groups of members and their rosters show up here.
          </EmptyState>
        )}
        {groups.length > 0 && visibleGroups.length === 0 && (
          <EmptyState art="search" title="No groups match">
            {q
              ? `No ${status === "all" ? "" : status + " "}groups match "${query.trim()}".`
              : `No ${status} groups.`}
          </EmptyState>
        )}
        {GROUP_KIND_ORDER.map((kind) => {
          const kindGroups = visibleGroups.filter((g) => groupKind(g) === kind);
          if (kindGroups.length === 0) return null;
          return (
            <div key={kind} className="space-y-1.5">
              <h2 className="font-heading text-base font-semibold text-foreground">
                {GROUP_KIND_LABELS[kind]}
              </h2>
              {kindGroups.map((g) => (
                <div
                  key={g.id}
                  className="relative after:absolute after:inset-x-3 after:bottom-0 after:h-px after:bg-border/40 last:after:hidden"
                >
                  <GroupCard
                    group={g}
                    members={members}
                    membersById={membersById}
                    canEdit={canEditGroup(
                      { type: g.type, systemKey: g.systemKey, staticMemberIds: g.memberIds, createdById: g.createdById },
                      { userId: viewerId, manageAll: canManage },
                    )}
                    selected={selectedGroupIds.has(g.id)}
                    onToggleSelected={() => toggleGroup(g.id)}
                  />
                </div>
              ))}
            </div>
          );
        })}
      </div>

      <GroupsBulkBar
        groupCount={selectedGroups.length}
        memberIds={selectedMemberIds}
        membersById={membersById}
        onClear={() => setSelectedGroupIds(new Set())}
      />

      <Modal
        open={creating}
        onClose={() => setCreating(false)}
        labelledBy="create-group-title"
        containerClassName={modalCardClass("max-w-lg")}
      >
        <CreateGroupForm
          members={members}
          terms={terms}
          onDone={() => setCreating(false)}
        />
      </Modal>
    </div>
  );
}

function StatusTabs({
  status,
  onChange,
}: {
  status: StatusFilter;
  onChange: (s: StatusFilter) => void;
}) {
  return (
    <Segmented<StatusFilter>
      value={status}
      onChange={onChange}
      ariaLabel="Group status"
      size="md"
      options={[
        { value: "active", label: "Active" },
        { value: "archived", label: "Archived" },
        { value: "all", label: "All" },
      ]}
    />
  );
}

export function groupMemberOptions(members: MemberCardData[]) {
  return members
    .filter((m) => m.isCurrentMember)
    .map((m) => ({ value: m.id, label: memberLabel(m), description: m.daliEmail ?? undefined }));
}

function CreateGroupForm({
  members,
  terms,
  onDone,
}: {
  members: MemberCardData[];
  terms: TermOption[];
  onDone: () => void;
}) {
  const fetcher = useFetcher();
  const [name, setName] = useState("");
  const [selected, setSelected] = useState<string[]>([]);
  // "always" = never term-bound; "terms" = archive after the chosen term(s) end.
  const [scope, setScope] = useState<"always" | "terms">("always");
  const [boundTerms, setBoundTerms] = useState<string[]>([]);

  const submitting = fetcher.state !== "idle";
  const termsOk = scope === "always" || boundTerms.length > 0;
  const canSubmit =
    name.trim().length > 0 && selected.length > 0 && termsOk && !submitting;

  return (
    <div className="space-y-3">
      <ModalHeader
        titleId="create-group-title"
        title="New group"
        onClose={onDone}
        closeLabel="Cancel"
        className="mb-0"
      />
      <fetcher.Form
        method="post"
        onSubmit={(e) => {
          const fd = new FormData(e.currentTarget);
          // memberIds and boundTermIds travel as hidden comma-joined strings.
          fd.set("memberIds", selected.join(","));
          fd.set("boundTermIds", scope === "terms" ? boundTerms.join(",") : "");
          fetcher.submit(fd, { method: "post" });
          e.preventDefault();
          onDone();
        }}
        className="space-y-4"
      >
        <input type="hidden" name="intent" value="create-group" />
        <div>
          <label htmlFor="group-name" className="block text-sm font-medium text-foreground mb-1">
            Name
          </label>
          <TextInput
            id="group-name"
            name="name"
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="e.g. Active this term"
            required
          />
        </div>

        <fieldset className="space-y-2">
          <legend className="text-sm font-medium text-foreground mb-1">Duration</legend>
          <Radio
            name="scope"
            checked={scope === "always"}
            onChange={() => setScope("always")}
            label="Ongoing"
            description="Stays active until you archive it manually."
          />
          <Radio
            name="scope"
            checked={scope === "terms"}
            onChange={() => setScope("terms")}
            label="For specific term(s)"
            description="Auto-archives once the selected term(s) have ended."
          />
          {scope === "terms" && (
            <div className="flex flex-wrap gap-1.5 pl-6 pt-1">
              {terms.length === 0 && (
                <span className="text-xs text-muted-foreground">No terms available.</span>
              )}
              {terms.map((t) => {
                const on = boundTerms.includes(t.id);
                return (
                  <button
                    key={t.id}
                    type="button"
                    onClick={() =>
                      setBoundTerms(
                        on ? boundTerms.filter((x) => x !== t.id) : [...boundTerms, t.id],
                      )
                    }
                    aria-pressed={on}
                    className={`px-2.5 py-1 rounded-lg text-xs font-medium border transition-colors ${
                      on
                        ? "bg-os-accent text-os-bg border-os-accent"
                        : "bg-background text-foreground border-border hover:bg-muted/50"
                    }`}
                  >
                    {t.code}
                  </button>
                );
              })}
            </div>
          )}
        </fieldset>

        <div>
          <span className="block text-sm font-medium text-foreground mb-1">
            Members ({selected.length})
          </span>
          <MultiSelect
            values={selected}
            onChange={setSelected}
            options={groupMemberOptions(members)}
            searchable
            ariaLabel="Members"
            placeholder="Add members"
            searchPlaceholder="Search by name or email"
          />
        </div>

        <div className="flex items-center justify-end gap-2 pt-1">
          {!canSubmit && !submitting && (
            <span className="mr-auto text-xs text-muted-foreground">
              {name.trim().length === 0
                ? "Add a name to continue."
                : selected.length === 0
                  ? "Select at least one member."
                  : !termsOk
                    ? "Pick at least one term."
                    : ""}
            </span>
          )}
          <button
            type="button"
            onClick={onDone}
            className="os-btn-ghost"
          >
            Cancel
          </button>
          <button
            type="submit"
            disabled={!canSubmit}
            className={cn(
              "disabled:opacity-60",
              "os-btn-primary",
            )}
          >
            Create group
          </button>
        </div>
      </fetcher.Form>
    </div>
  );
}

function GroupCard({
  group,
  members,
  membersById,
  canEdit,
  selected,
  onToggleSelected,
}: {
  group: GroupRow;
  members: MemberCardData[];
  membersById: Map<string, MemberCardData>;
  canEdit: boolean;
  selected: boolean;
  onToggleSelected: () => void;
}) {
  const fetcher = useFetcher();
  const confirmSubmit = useConfirmSubmit();
  const [expanded, setExpanded] = useState(false);
  const [addingMember, setAddingMember] = useState(false);
  const [query, setQuery] = useState("");

  const isSystem = group.systemKey !== null;
  const editable = canEdit;
  const available = members.filter(
    (m) => m.isCurrentMember && !group.memberIds.includes(m.id),
  );
  const filtered = available.filter((m) => {
    if (!query) return true;
    const q = query.toLowerCase();
    return (
      `${m.firstName} ${m.lastName}`.toLowerCase().includes(q) ||
      (m.daliEmail ?? "").toLowerCase().includes(q)
    );
  });

  return (
    <div
      className={cn(
        "rounded-os-card transition-colors",
        // Open groups take a faint wash of the area accent (the Lab blue on
        // this page); closed rows stay flat with a neutral hover.
        expanded
          ? "bg-[color-mix(in_srgb,var(--color-os-accent)_7%,var(--color-os-card))]"
          : "hover:bg-os-hover",
        group.archived && "opacity-75",
      )}
    >
      {/* Collapsed header: metadata only. Clicking the row toggles expansion. */}
      <div className="flex items-center gap-3 px-3 py-2">
        <Checkbox
          shape="square"
          tone="os"
          aria-label={`Select ${group.name}`}
          checked={selected}
          onChange={onToggleSelected}
        />
        <button
          type="button"
          onClick={() => setExpanded((v) => !v)}
          aria-expanded={expanded}
          className="flex min-w-0 flex-1 items-center gap-3 rounded-os-item text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-os-focus"
        >
          {expanded ? (
            <ChevronDown aria-hidden className="h-4 w-4 shrink-0 text-os-accent" />
          ) : (
            <ChevronRight aria-hidden className="h-4 w-4 shrink-0 text-muted-foreground" />
          )}
          <span className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1">
            <span className="text-base font-medium text-foreground [overflow-wrap:anywhere]">
              {group.name}
            </span>
            {isSystem && (
              <Tooltip
                content="Membership updates automatically from assignments. You can’t edit or delete this group."
                variant="rich"
              >
                <span
                  className={cn(
                    "font-semibold uppercase tracking-wide",
                    "rounded-[6px] bg-os-accent/25 px-2.5 py-0.5 text-xs text-os-accent",
                  )}
                >
                  Auto
                </span>
              </Tooltip>
            )}
            {group.archived && (
              <span
                className={cn(
                  "font-medium uppercase tracking-wide",
                  "rounded-[6px] bg-os-amber/15 px-2.5 py-0.5 text-xs text-os-amber",
                )}
              >
                Archived
              </span>
            )}
            {group.boundTermCodes.length > 0 && (
              <span
                className={cn(
                  "font-medium",
                  "rounded-[6px] bg-os-container px-3 py-1 text-xs text-foreground",
                )}
              >
                {group.boundTermCodes.join(", ")}
              </span>
            )}
            <span className={cn("font-normal text-muted-foreground", "text-sm")}>
              {group.memberIds.length} member{group.memberIds.length === 1 ? "" : "s"}
            </span>
          </span>
        </button>
        <div className="flex items-center gap-1 flex-shrink-0">
            <GroupActionsMenu
              groupName={group.name}
              memberIds={group.memberIds}
              people={group.memberIds.flatMap((id) => membersById.get(id) ?? [])}
            />
            {isSystem && group.directoryHref && (
              <Tooltip content="Open in People directory">
                <Link
                  to={group.directoryHref}
                  aria-label={`Open ${group.name} in People directory`}
                  className="text-muted-foreground hover:text-foreground p-1"
                >
                  <ExternalLink className="w-4 h-4" />
                </Link>
              </Tooltip>
            )}
            {editable && (
              <>
                {/* Term-archived groups can be reactivated by clearing the manual
                    flag too; the Archive/Restore toggle keys off the effective
                    state. A manual archive overrides term state either way. */}
                <fetcher.Form method="post">
                  <input
                    type="hidden"
                    name="intent"
                    value={group.archived ? "unarchive-group" : "archive-group"}
                  />
                  <input type="hidden" name="groupId" value={group.id} />
                  <Tooltip content={group.archived ? "Restore group" : "Archive group"}>
                    <button
                      type="submit"
                      aria-label={`${group.archived ? "Restore" : "Archive"} group ${group.name}`}
                      className="text-muted-foreground hover:text-foreground p-1"
                    >
                      {group.archived ? (
                        <ArchiveRestore className="w-4 h-4" />
                      ) : (
                        <Archive className="w-4 h-4" />
                      )}
                    </button>
                  </Tooltip>
                </fetcher.Form>
                <fetcher.Form
                  method="post"
                  onSubmit={confirmSubmit({
                    title: `Delete group "${group.name}"?`,
                    description:
                      "Any document shares and scheduling audiences that reference this group will stop working. This can't be undone.",
                    confirmLabel: "Delete",
                    tone: "destructive",
                  })}
                >
                  <input type="hidden" name="intent" value="delete-group" />
                  <input type="hidden" name="groupId" value={group.id} />
                  <button
                    type="submit"
                    aria-label={`Delete group ${group.name}`}
                    className="text-muted-foreground hover:text-destructive p-1"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </fetcher.Form>
              </>
            )}
          </div>
      </div>

      {expanded && (
        <div className="px-3 pb-3 space-y-3">
          {group.memberIds.length === 0 && (
            <p className="text-sm text-muted-foreground/70">No members.</p>
          )}
          <GroupRoster
            memberIds={group.memberIds}
            membersById={membersById}
            removable={editable}
            groupId={group.id}
          />

          {editable && !addingMember && available.length > 0 && (
            <button
              type="button"
              onClick={() => setAddingMember(true)}
              className={cn(
                "inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium bg-muted text-muted-foreground hover:bg-muted/80",
                "rounded-lg",
              )}
            >
              <Plus className="w-3 h-3" /> Add member
            </button>
          )}

          {editable && addingMember && (
            <div
              className={cn(
                "bg-os-bg dark:bg-os-card p-2 space-y-2",
                "rounded-os-item",
              )}
            >
              <SearchInput
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                aria-label={`Search members to add to ${group.name}`}
                placeholder="Search…"
                size="sm"
                containerClassName="w-full"
              />
              <div className="max-h-40 overflow-y-auto">
                {filtered.slice(0, 30).map((m) => (
                  <fetcher.Form
                    key={m.id}
                    method="post"
                    onSubmit={() => {
                      setAddingMember(false);
                      setQuery("");
                    }}
                  >
                    <input type="hidden" name="intent" value="add-member" />
                    <input type="hidden" name="groupId" value={group.id} />
                    <input type="hidden" name="userId" value={m.id} />
                    <button
                      type="submit"
                      className="w-full text-left px-2 py-1 text-sm hover:bg-muted/50 rounded"
                    >
                      {memberLabel(m)}
                    </button>
                  </fetcher.Form>
                ))}
              </div>
              <div className="flex justify-end">
                <button
                  type="button"
                  onClick={() => {
                    setAddingMember(false);
                    setQuery("");
                  }}
                  className="text-xs text-muted-foreground hover:text-foreground"
                >
                  Cancel
                </button>
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
