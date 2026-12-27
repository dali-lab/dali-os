import { Table } from "~/components/ui/Table";
import { Link, useNavigate } from "react-router";
import { fullName } from "~/lib/display";
import { Avatar } from "~/components/ui/Avatar";
import { LoadMore } from "~/components/ui/Pager";
import { useClientSlice } from "~/hooks/useClientSlice";
import { isNewMember, isBirthdayToday } from "~/members/lib/warmth";
import { WarnedAvatar } from "~/mentorship/components/WarnedAvatar";
import { NewDot, BirthdayBadge } from "~/members/components/WarmthBadges";
import { MoreHorizontal } from "lucide-react";
import { Menu, MenuItem } from "~/components/ui/floating";
import { Checkbox } from "~/components/ui/Checkbox";
import { IconButton } from "~/components/ui/IconButton";
import { cn } from "~/lib/cn";
import { Pill } from "~/components/ui/Pill";

export type MemberSelection = {
  ids: ReadonlySet<string>;
  onToggle: (id: string, shiftKey: boolean) => void;
  onToggleAll: (checked: boolean) => void;
};

export type MemberStatus = "active" | "alumni";

export type MemberRow = {
  id: string;
  firstName: string;
  lastName: string;
  email: string | null;
  pronouns: string | null;
  classYear: number | null;
  // Grad/professional school label ("Thayer" etc.) shown in place of a class
  // year for enrolled grad students; null for undergrads and employees.
  gradProgram: string | null;
  photoUrl: string | null;
  // Full-time staff (AdminMembership.isStaff) — shown as a Staff badge.
  isStaff: boolean;
  coreTitles: string[];
  // Each domain the member is eligible for, with their level — rendered as
  // pills in the Roles column. Same source as the staffing boards.
  domainRoles: { domainName: string; level: string }[];
  // Warmth surfaces: "New" pill (recently joined) + 🎂 on the day.
  createdAt: string;
  onboardedAt: string | null;
  birthday: string | null;
  hasWarning: boolean;
  // What the filter builder matches against, keyed by FILTER_COLUMNS.
  cells: Record<string, string | string[]>;
};

const hasRoles = (m: MemberRow) => m.coreTitles.length > 0 || m.domainRoles.length > 0;

function MemberRoleTags({ member, className }: { member: MemberRow; className?: string }) {
  return (
    <span className={cn("flex flex-wrap gap-1", className)}>
      {member.coreTitles.map((t) => (
        <span key={`core-${t}`} title={`Core role: ${t}`} className="inline-flex max-w-full">
          <Pill>{t}</Pill>
        </span>
      ))}
      {member.domainRoles.map((r, i) => (
        <span
          key={`domain-${r.domainName}-${i}`}
          title={r.level ? `Domain Lead for ${r.domainName} (Level ${r.level})` : `Domain Lead for ${r.domainName}`}
          className="inline-flex max-w-full"
        >
          <Pill>{r.domainName}</Pill>
        </span>
      ))}
    </span>
  );
}

export function MembersTable({
  rows,
  status,
  resetKey,
  selection,
}: {
  rows: MemberRow[];
  status: MemberStatus;
  resetKey: string;
  selection?: MemberSelection;
}) {
  const { visible, pager } = useClientSlice(rows, { resetKey });
  const navigate = useNavigate();
  // Alumni view swaps the Roles column for Class — roles are largely historical
  // for alumni, and class year is the more useful axis.
  const showClass = status === "alumni";
  const open = (m: MemberRow) => navigate(`/members/${m.id}`);
  return (
    <div>
      <Table fixed>
        <colgroup>
          {selection && <col className="w-10" />}
          <col className="md:w-[46%]" />
          <col className="max-md:hidden" />
          <col className="w-12 touch:w-16" />
        </colgroup>
        <thead>
          <tr>
            {selection && (
              <th data-check>
                <Checkbox
                  aria-label="Select everyone listed"
                  checked={rows.length > 0 && rows.every((r) => selection.ids.has(r.id))}
                  onChange={(e) => selection.onToggleAll(e.target.checked)}
                />
              </th>
            )}
            <th>Member</th>
            <th className="max-md:hidden">{showClass ? "Class" : "Roles"}</th>
            <th>
              <span className="sr-only">Actions</span>
            </th>
          </tr>
        </thead>
        <tbody>
          {visible.map((m) => {
            const name = fullName(m) || "Member";
            const isNew =
              status === "active" &&
              isNewMember(
                {
                  onboardedAt: m.onboardedAt ? new Date(m.onboardedAt) : null,
                  createdAt: new Date(m.createdAt),
                },
                new Date(),
              );
            return (
              <tr
                key={m.id}
                onClick={() => open(m)}
                data-selected={selection?.ids.has(m.id)}
                className="cursor-pointer"
              >
                {selection && (
                  <td data-check onClick={(e) => e.stopPropagation()}>
                    <Checkbox
                      aria-label={`Select ${name}`}
                      checked={selection.ids.has(m.id)}
                      onChange={() => undefined}
                      onClick={(e) => selection.onToggle(m.id, e.shiftKey)}
                    />
                  </td>
                )}
                <td>
                  <div className="flex items-center gap-3">
                    <WarnedAvatar photoUrl={m.photoUrl} name={name} size="sm" userId={m.id} className="flex-shrink-0" warned={m.hasWarning} />
                    <div className="flex min-w-0 flex-col leading-tight">
                      <span className="flex items-center gap-1.5">
                        <Link
                          to={`/members/${m.id}`}
                          onClick={(e) => e.stopPropagation()}
                          className="truncate text-sm text-foreground hover:underline"
                        >
                          {m.firstName} {m.lastName}
                        </Link>
                        {isNew && <NewDot />}
                        {m.birthday && isBirthdayToday(new Date(m.birthday), new Date()) && <BirthdayBadge />}
                        {m.isStaff && <Pill>Staff</Pill>}
                      </span>
                      {m.email && <span className="truncate text-xs text-muted-foreground">{m.email}</span>}
                      {showClass
                        ? m.classYear && <span className="text-xs text-muted-foreground md:hidden">Class of {m.classYear}</span>
                        : hasRoles(m) && <MemberRoleTags member={m} className="mt-1 md:hidden" />}
                    </div>
                  </div>
                </td>
                <td className="max-md:hidden">
                  {showClass ? (
                    <span className="text-xs text-muted-foreground">
                      {m.classYear ? `Class of ${m.classYear}` : (m.gradProgram ?? "—")}
                    </span>
                  ) : !hasRoles(m) ? (
                    <span className="text-xs text-muted-foreground">—</span>
                  ) : (
                    <MemberRoleTags member={m} />
                  )}
                </td>
                <td className="text-right" onClick={(e) => e.stopPropagation()}>
                  <Menu
                    align="right"
                    ariaLabel={`Actions for ${name}`}
                    trigger={
                      <IconButton label={`Actions for ${name}`} icon={MoreHorizontal} />
                    }
                  >
                    <MenuItem onSelect={() => open(m)}>View profile</MenuItem>
                    {m.email && (
                      <MenuItem onSelect={() => void navigator.clipboard?.writeText(m.email!)}>Copy email</MenuItem>
                    )}
                  </Menu>
                </td>
              </tr>
            );
          })}
        </tbody>
      </Table>
      <LoadMore {...pager} />
    </div>
  );
}
