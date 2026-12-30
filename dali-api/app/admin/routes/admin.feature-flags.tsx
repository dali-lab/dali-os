// Admin → Platform → Feature flags. The registry (app/lib/feature-flags.ts)
// declares which flags exist; the FeatureFlag row is authoritative for
// targeting once saved.

import { resolvePhotoUrl } from "~/lib/photo";
import { FilterBar, filterCountText } from "~/components/FilterBar";
import { ToggleChip } from "~/components/ui/ToggleChip";
import { redirect, useFetcher, useLoaderData, useRevalidator } from "react-router";
import { useSearchParamState } from "~/hooks/useSearchParamState";
import { useEffect, useMemo, useState } from "react";
import { ChevronDown, X } from "lucide-react";
import { useDialog } from "~/components/ui/dialog";
import type { Route } from "./+types/admin.feature-flags";
import { AdminSectionHeader, adminHandle } from "~/admin/adminNav";
import { Pill } from "~/admin/components/console-ui";
import { FeatureFlagsEmpty } from "~/admin/components/AdminEmptyStates";
import { useOsChrome } from "~/components/os-chrome";
import { prisma } from "~/lib/db.server";
import { requireAuth } from "~/lib/auth";
import { redirectToLogin } from "~/lib/login-next";
import { isCore, isAdmin, currentTermMemberWhere } from "~/lib/roles";
import { MEMBER_LIST_ORDER_BY } from "~/lib/prisma-shapes";
import { fullName, formatDateShort } from "~/lib/display";
import { cn } from "~/lib/cn";
import { ROLE_TARGETS, type RoleTarget } from "~/lib/feature-flags";
import { listFlagsForAdmin, type AdminFlagView } from "~/lib/feature-flags.server";
import { Toggle } from "~/components/ui/Toggle";
import { Checkbox } from "~/components/ui/Checkbox";
import { Radio } from "~/components/ui/Radio";
import { InfoTip, Tooltip } from "~/components/ui/floating";
import { PersonPicker } from "~/components/ui/PersonPicker";
import { Button } from "~/components/ui/Button";

export const handle = adminHandle("flags");

export const meta: Route.MetaFunction = () => [
  { title: "Feature flags · Admin · DALI OS" },
];

const ROLE_LABELS: Record<RoleTarget, string> = {
  isCore: "Core",
  isAdmin: "Admin",
  isDomainLead: "Domain Lead",
  isInstructor: "Instructor",
  isInterviewer: "Interviewer",
  isStaff: "Staff",
  hasAlumniView: "Alumni",
};

export async function loader({ request }: Route.LoaderArgs) {
  const auth = await requireAuth(request);
  if (!auth.ok) return redirectToLogin(request);
  if (!(await isCore(auth.user.sub))) return redirect("/");

  const memberWhere = await currentTermMemberWhere();
  const [flags, rows, users, viewerIsAdmin] = await Promise.all([
    listFlagsForAdmin(),
    prisma.featureFlag.findMany({ select: { key: true, updatedAt: true } }),
    prisma.user.findMany({
      where: memberWhere,
      orderBy: MEMBER_LIST_ORDER_BY,
      select: { id: true, firstName: true, lastName: true, daliEmail: true, photoUrl: true },
    }),
    isAdmin(auth.user.sub),
  ]);
  const updatedAt: Record<string, string> = Object.fromEntries(
    rows.map((r) => [r.key, r.updatedAt.toISOString()]),
  );

  return {
    flags,
    updatedAt,
    members: await Promise.all(
      users.map(async (u) => ({
        id: u.id,
        name: fullName(u),
        email: u.daliEmail,
        photoUrl: await resolvePhotoUrl(u.photoUrl),
      })),
    ),
    viewerIsAdmin,
  };
}

type Member = { id: string; name: string; email: string | null; photoUrl: string | null };
type Targeting = Pick<AdminFlagView, "enabled" | "everyone" | "roles" | "userIds" | "variant">;

/** Who a flag is on for, in a few words, for the row's pill. */
export function flagTargetSummary(
  t: Pick<Targeting, "enabled" | "everyone" | "roles" | "userIds">,
): string {
  if (!t.enabled) return "Off";
  if (t.everyone) return "Everyone";
  const parts: string[] = [];
  if (t.roles.length > 0) parts.push(t.roles.map((r) => ROLE_LABELS[r]).join(", "));
  if (t.userIds.length > 0) {
    parts.push(`${t.userIds.length} ${t.userIds.length === 1 ? "person" : "people"}`);
  }
  return parts.length > 0 ? parts.join(" + ") : "No one";
}

/** A save that newly turns Everyone on reaches every user, so it confirms first. */
export function needsEveryoneConfirm(
  next: Pick<Targeting, "everyone">,
  saved: Pick<Targeting, "everyone">,
): boolean {
  return next.everyone && !saved.everyone;
}

export function matchesFlagQuery(
  flag: { key: string; label: string; description: string },
  query: string,
): boolean {
  const q = query.trim().toLowerCase();
  return !q || `${flag.key} ${flag.label} ${flag.description}`.toLowerCase().includes(q);
}

function formatUpdated(iso: string | undefined): string {
  if (!iso) return "Default";
  return formatDateShort(iso);
}

const sameSet = (a: readonly string[], b: readonly string[]) =>
  a.slice().sort().join() === b.slice().sort().join();

function usePersistFlag(flag: AdminFlagView, memberCount: number) {
  const fetcher = useFetcher<{ ok?: boolean; error?: string }>();
  const revalidator = useRevalidator();
  const dialog = useDialog();

  useEffect(() => {
    if (fetcher.state === "idle" && fetcher.data?.ok) revalidator.revalidate();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [fetcher.state]);

  async function persist(next: Targeting) {
    if (needsEveryoneConfirm(next, flag)) {
      const countLabel = memberCount > 0 ? ` (${memberCount} users)` : "";
      const ok = await dialog.confirm({
        title: `Enable ${flag.label} for everyone${countLabel}?`,
        description: `This turns on "${flag.key}" for all users regardless of role or individual targeting.`,
        confirmLabel: "Enable for everyone",
      });
      if (!ok) return;
    }
    fetcher.submit(
      { ...next, note: flag.note },
      { method: "PATCH", action: `/api/feature-flags/${flag.key}`, encType: "application/json" },
    );
  }

  return { fetcher, persist };
}

function FlagRow({
  flag,
  members,
  updatedAt,
  first,
}: {
  flag: AdminFlagView;
  members: Member[];
  updatedAt: string | undefined;
  first: boolean;
}) {
  const { bodyText } = useOsChrome();
  const toggle = usePersistFlag(flag, members.length);
  const save = usePersistFlag(flag, members.length);
  const busy = toggle.fetcher.state !== "idle" || save.fetcher.state !== "idle";

  const [open, setOpen] = useState(false);
  const [everyone, setEveryone] = useState(flag.everyone);
  const [roles, setRoles] = useState<RoleTarget[]>(flag.roles);
  const [userIds, setUserIds] = useState<string[]>(flag.userIds);
  const [variant, setVariant] = useState<string | null>(flag.variant);

  const pending = toggle.fetcher.json as { enabled?: boolean } | undefined;
  const enabled =
    toggle.fetcher.state !== "idle" && pending?.enabled != null ? pending.enabled : flag.enabled;

  const memberById = useMemo(() => new Map(members.map((m) => [m.id, m])), [members]);
  const addPeople = useMemo(
    () =>
      members
        .filter((m) => !userIds.includes(m.id))
        .map((m) => ({ id: m.id, name: m.name, photoUrl: m.photoUrl, secondary: m.email })),
    [members, userIds],
  );

  const dirty =
    everyone !== flag.everyone ||
    variant !== flag.variant ||
    !sameSet(roles, flag.roles) ||
    !sameSet(userIds, flag.userIds);

  const error =
    (toggle.fetcher.state === "idle" && toggle.fetcher.data?.error) ||
    (save.fetcher.state === "idle" && save.fetcher.data?.error) ||
    null;
  const justSaved = save.fetcher.state === "idle" && save.fetcher.data?.ok === true && !dirty;

  // The list switch flips only the master switch on the saved targeting, so an
  // unsaved edit in the open editor never goes live by accident.
  const flip = () =>
    void toggle.persist({
      enabled: !flag.enabled,
      everyone: flag.everyone,
      roles: flag.roles,
      userIds: flag.userIds,
      variant: flag.variant,
    });
  const saveDraft = () =>
    void save.persist({ enabled: flag.enabled, everyone, roles, userIds, variant });

  const variantLabel = flag.variants.find((v) => v.value === flag.variant)?.label;
  const panelId = `flag-${flag.key}-editor`;

  return (
    <li className={cn(!first && "border-t border-border")}>
      <div className="flex items-center gap-4 px-6 py-4">
        <button
          type="button"
          onClick={() => setOpen((v) => !v)}
          aria-expanded={open}
          aria-controls={panelId}
          className="flex min-w-0 flex-1 items-start gap-3 text-left"
        >
          <ChevronDown
            className={cn(
              "mt-0.5 size-icon shrink-0 text-os-muted transition-transform",
              !open && "-rotate-90",
            )}
            aria-hidden
          />
          <span className="min-w-0 flex-1">
            <span className="flex flex-wrap items-center gap-2">
              <code className="font-mono text-sm text-foreground">{flag.key}</code>
              <Pill tone={enabled ? "ok" : "idle"}>{flagTargetSummary({ ...flag, enabled })}</Pill>
              {variantLabel && <Pill>{variantLabel}</Pill>}
            </span>
            <span className="mt-0.5 block text-sm text-muted-foreground">
              <span className="font-medium text-foreground">{flag.label}</span>
              {flag.description && <> · {flag.description}</>}
            </span>
          </span>
        </button>
        <span className="hidden w-24 text-right text-xs text-os-muted sm:block">
          {formatUpdated(updatedAt)}
        </span>
        <Toggle
          tone="os"
          checked={enabled}
          disabled={busy}
          aria-label={`Turn ${flag.key} ${enabled ? "off" : "on"}`}
          onChange={flip}
        />
      </div>
      {error && !open && <p className="-mt-2 px-6 pb-3 text-xs text-destructive">{error}</p>}

      {open && (
        <div
          id={panelId}
          className="flex flex-col gap-5 border-t border-border px-6 py-5 sm:pl-13"
        >
          {!enabled && (
            <p className={bodyText}>
              This flag is off for everyone. Targeting saved here applies once it is on.
            </p>
          )}

          {flag.variants.length > 0 && (
            <div className="flex flex-col gap-2">
              <p className="text-xs font-semibold text-os-muted">Which one</p>
              <div className="grid gap-2 sm:grid-cols-2">
                {flag.variants.map((v) => (
                  <Radio
                    key={v.value}
                    name={`${flag.key}-variant`}
                    checked={variant === v.value}
                    onChange={() => setVariant(v.value)}
                    label={v.label}
                    description={v.description}
                    className={cn(
                      "rounded-os-item border px-3 py-2.5",
                      variant === v.value ? "border-os-accent-ink bg-os-accent-ink/5" : "border-border",
                    )}
                  />
                ))}
              </div>
            </div>
          )}

          <div className="flex items-center gap-1.5">
            <Checkbox
              tone="os"
              checked={everyone}
              onChange={(e) => setEveryone(e.target.checked)}
              label="Everyone"
              description="On for all users"
            />
            <InfoTip content="When checked, this flag is on for every user regardless of role or person targeting. Turn the switch off to turn it off for all." />
          </div>

          <div className="flex flex-col gap-2">
            <p className="inline-flex items-center gap-1 text-xs font-semibold text-os-muted">
              Roles
              <InfoTip content="The flag is on for any user who holds at least one of these roles. Ignored when Everyone is checked." />
            </p>
            <div className="flex flex-wrap gap-2">
              {ROLE_TARGETS.map((r) => {
                const on = roles.includes(r);
                return (
                  <ToggleChip
                    key={r}
                    on={on}
                    disabled={everyone}
                    onToggle={() =>
                      setRoles((prev) => (prev.includes(r) ? prev.filter((x) => x !== r) : [...prev, r]))
                    }
                  >
                    {ROLE_LABELS[r]}
                  </ToggleChip>
                );
              })}
            </div>
          </div>

          <div className="flex flex-col gap-2">
            <p className="inline-flex items-center gap-1 text-xs font-semibold text-os-muted">
              Specific people
              <InfoTip content="Individual users who always get this flag regardless of role. Useful for staged rollouts or testing with named members." />
            </p>
            <div className="flex flex-wrap items-center gap-1.5">
              {userIds.map((id) => {
                const name = memberById.get(id)?.name ?? id;
                return (
                  <span
                    key={id}
                    className="inline-flex items-center gap-1 rounded-full border border-border py-1 pl-3 pr-1 text-sm text-foreground"
                  >
                    {name}
                    <Tooltip content="Remove">
                      <button
                        type="button"
                        onClick={() => setUserIds((prev) => prev.filter((x) => x !== id))}
                        aria-label={`Remove ${name}`}
                        className="rounded-full p-0.5 text-os-muted transition-colors hover:bg-muted hover:text-foreground"
                      >
                        <X className="size-icon-sm" />
                      </button>
                    </Tooltip>
                  </span>
                );
              })}
              <PersonPicker
                value={null}
                people={addPeople}
                onChange={(id) => id && setUserIds((prev) => (prev.includes(id) ? prev : [...prev, id]))}
                ariaLabel={`Add a person to ${flag.key}`}
                placeholder="Add a person by name or email"
                noMatchesLabel={addPeople.length === 0 ? "Everyone is added" : "No matches"}
                className="min-w-64"
              />
            </div>
          </div>

          <div className="flex items-center gap-3">
            <Button pending={save.fetcher.state !== "idle"} variant="primary" type="button"
              disabled={busy || !dirty}
              onClick={saveDraft}>
              Save
            </Button>
            {error && <span className="text-xs text-destructive">{error}</span>}
            {justSaved && <span className="text-xs text-os-green">Saved</span>}
          </div>
        </div>
      )}
    </li>
  );
}

export default function AdminFeatureFlags() {
  const { flags, members, updatedAt } = useLoaderData<typeof loader>();
  const { panel, bodyText } = useOsChrome();
  const [query, setQuery] = useSearchParamState("q", { debounceMs: 300 });
  const visible = flags.filter((f) => matchesFlagQuery(f, query));

  return (
    <div className="flex flex-col gap-6">
      <AdminSectionHeader section="platform" />
        <FilterBar
          search={{ value: query, onChange: setQuery, placeholder: "Search flags" }}
          columns={[]}
          count={filterCountText(visible.length, flags.length, ["flag", "flags"])}
          end={
            <InfoTip content="A flag is on for someone when its switch is on and any target matches: everyone, a role they have, or their name. Turn the switch off to turn it off for everyone at once." />
          }
        />
      <ul className={panel}>
        {visible.map((flag, i) => (
          <FlagRow
            key={flag.key}
            flag={flag}
            members={members}
            updatedAt={updatedAt[flag.key]}
            first={i === 0}
          />
        ))}
        {visible.length === 0 && (
          <li>
            <FeatureFlagsEmpty hasFlags={flags.length > 0} query={query} onClear={() => setQuery("")} />
          </li>
        )}
      </ul>
    </div>
  );
}
