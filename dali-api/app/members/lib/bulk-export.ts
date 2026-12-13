import { rowsToCsv } from "~/lib/csv";
import type { MemberRow } from "~/members/components/MembersTable";

export function selectedRows(rows: MemberRow[], selected: ReadonlySet<string>): MemberRow[] {
  return rows.filter((r) => selected.has(r.id));
}

type CsvPerson = {
  firstName: string;
  lastName: string;
  email: string | null;
  classYear?: number | null;
  isStaff?: boolean;
  coreTitles: string[];
  domainRoles: { domainName: string }[];
};

export function emailList(rows: { email: string | null }[]): string[] {
  return [...new Set(rows.map((r) => r.email).filter((e): e is string => Boolean(e)))];
}

export function membersCsv(rows: CsvPerson[]): string {
  return rowsToCsv([
    ["First name", "Last name", "Email", "Class year", "Roles", "Domains"],
    ...rows.map((r) => [
      r.firstName,
      r.lastName,
      r.email ?? "",
      r.classYear ?? "",
      [...r.coreTitles, ...(r.isStaff ? ["Staff"] : [])].join("; "),
      r.domainRoles.map((d) => d.domainName).join("; "),
    ]),
  ]);
}

export function rangeIds(orderedIds: string[], fromId: string, toId: string): string[] {
  const a = orderedIds.indexOf(fromId);
  const b = orderedIds.indexOf(toId);
  if (a === -1 || b === -1) return [toId];
  const [lo, hi] = a < b ? [a, b] : [b, a];
  return orderedIds.slice(lo, hi + 1);
}
