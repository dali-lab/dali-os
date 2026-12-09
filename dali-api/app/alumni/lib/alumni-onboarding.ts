import { titleCase } from "~/lib/title-case";
import { AUTH_TILES, type AuthTile } from "~/components/auth/auth-tiles";
import { LEGACY_DOMAIN_ID } from "~/lib/prisma-shapes";

export const FORM_STEPS = ["email", "details", "about", "openTo"] as const;
export type FormStep = (typeof FORM_STEPS)[number];
export type OnboardingStep = FormStep | "lab";

export function isOnboardingStep(value: unknown): value is OnboardingStep {
  return value === "lab" || (FORM_STEPS as readonly unknown[]).includes(value);
}

export function isStudentAddress(address: string): boolean {
  return address.trim().toLowerCase().endsWith("@dartmouth.edu");
}

export function withoutStudentAddresses<
  T extends { options: { address: string; current?: boolean }[]; preselected: string | null },
>(
  data: T,
): T {
  const options = data.options.filter((o) => !isStudentAddress(o.address));
  const preselected =
    data.preselected && !isStudentAddress(data.preselected)
      ? data.preselected
      : (options.find((o) => o.current)?.address ?? null);
  return { ...data, options, preselected };
}

export const ONBOARDING_STEPS = 3;
export const WALL_SIZE = 18;

export const ONBOARDING_SCREENS = ["start", "email", "details", "about", "openTo", "done"] as const;
export type OnboardingScreen = (typeof ONBOARDING_SCREENS)[number];

export const WALL_FILLED_BY_SCREEN: Record<OnboardingScreen, number> = {
  start: 0,
  email: 0,
  details: 6,
  about: 12,
  openTo: 15,
  done: WALL_SIZE,
};

export function screenForStep(step: OnboardingStep | null): OnboardingScreen {
  return step === null || step === "lab" ? "start" : step;
}

export function onboardingExitPath(next: string | null | undefined): string {
  return next && next.startsWith("/") && !next.startsWith("//") && !next.startsWith("/\\") ? next : "/";
}

export function withNext(path: string, next: string | null | undefined): string {
  return next ? `${path}?next=${encodeURIComponent(next)}` : path;
}

const WALL_EXCLUDED = new Set(["t1", "t3", "t18"]);

export const WALL_TILES: AuthTile[] = AUTH_TILES.filter((t) => !WALL_EXCLUDED.has(t.id));

const WALL_ORDER = [
  "t4", "t11", "t8", "t14", "t5", "t15", "t2", "t9",
  "t16", "t6", "t12", "t13", "t17", "t7", "t10", "t19", "t20", "t21",
];

export const WALL_FILL_ORDER: AuthTile[] = WALL_ORDER.map((id) => WALL_TILES.find((t) => t.id === id)!);

export function wallFilledForScreen(screen: OnboardingScreen): number {
  return WALL_FILLED_BY_SCREEN[screen];
}

export function tileById(id: string): AuthTile {
  return AUTH_TILES.find((t) => t.id === id) ?? AUTH_TILES[1];
}

export type RoleFamily = "development" | "design" | "product" | "core" | "other";

export const FAMILY_MOTIF: Record<RoleFamily, AuthTile["motif"]> = {
  development: "dot",
  design: "flower",
  product: "ring",
  core: "quarter",
  other: "half",
};

export function roleFamily(label: string): RoleFamily {
  const l = label.toLowerCase();
  if (/design|ux|ui\b/.test(l)) return "design";
  if (/product|\bpm\b/.test(l)) return "product";
  if (/dev|engineer|full ?stack|front|back ?end|mobile|software|data|ml\b/.test(l)) return "development";
  return "other";
}

export type InviteTerm = { code: string; family: RoleFamily; projects: string[]; role: string };

export type InviteHistory = {
  classYear: number | null;
  projectCount: number;
  projectNames: string[];
  terms: InviteTerm[];
};

type TermRef = { id: string; code: string; sortKey: number };

export function buildInviteHistory(input: {
  classYear: number | null;
  assignments: readonly { project: { id: string; name: string }; term: TermRef; domain: { id?: string; displayName: string; code?: string } }[];
  core: readonly { term: TermRef }[];
}): InviteHistory {
  const byTerm = new Map<string, { term: TermRef; projects: string[]; families: { family: RoleFamily; role: string }[]; core: boolean }>();
  const slot = (term: TermRef) => {
    const cur = byTerm.get(term.id) ?? { term, projects: [], families: [], core: false };
    byTerm.set(term.id, cur);
    return cur;
  };
  const projectNames = new Map<string, string>();
  const chronological = [...input.assignments].sort((a, b) => a.term.sortKey - b.term.sortKey);
  for (const a of chronological) {
    projectNames.set(a.project.id, a.project.name);
    const t = slot(a.term);
    if (!t.projects.includes(a.project.name)) t.projects.push(a.project.name);
    const legacy = a.domain.id === LEGACY_DOMAIN_ID;
    t.families.push({ family: legacy ? "other" : roleFamily(`${a.domain.displayName} ${a.domain.code ?? ""}`), role: legacy ? "" : titleCase(a.domain.displayName) });
  }
  for (const c of input.core) slot(c.term).core = true;
  const terms = [...byTerm.values()]
    .sort((a, b) => a.term.sortKey - b.term.sortKey)
    .map((t): InviteTerm => {
      const known = t.families.find((f) => f.family !== "other");
      if (known) return { code: t.term.code, family: known.family, projects: t.projects, role: known.role };
      if (t.core) return { code: t.term.code, family: "core", projects: t.projects, role: "Core" };
      return { code: t.term.code, family: "other", projects: t.projects, role: t.families.find((f) => f.role)?.role ?? "" };
    });
  return { classYear: input.classYear, projectCount: projectNames.size, projectNames: [...projectNames.values()], terms };
}

export const TERM_STRIP_MAX = 12;
export const TERM_STRIP_WIDTH = 460;
const TERM_STRIP_GAP = 4;

export function termStripLayout(count: number): { shown: number; size: number; labelAll: boolean } {
  const shown = Math.min(count, TERM_STRIP_MAX);
  if (shown <= 7) return { shown, size: 60, labelAll: true };
  const fit = Math.floor((TERM_STRIP_WIDTH - TERM_STRIP_GAP * (shown - 1)) / shown);
  return { shown, size: Math.min(60, Math.max(35, fit)), labelAll: false };
}

export function projectsLine(names: readonly string[]): string {
  const head = names.slice(0, 4);
  const rest = names.length - head.length;
  if (rest > 0) return `${head.join(", ")} and ${rest} more`;
  return head.length > 1 ? `${head.slice(0, -1).join(", ")} and ${head[head.length - 1]}` : (head[0] ?? "");
}

export type WorthALookItem = { tileId: string; title: string; detail: string; to: string };

export function worthALookItems(w: { connect: { title: string; detail: string }; peers: { detail: string; to?: string } }): WorthALookItem[] {
  return [
    { tileId: "t8", title: "Opportunities", detail: "Jobs and internships shared by the DALI community", to: "/community/opportunities" },
    { tileId: "t14", title: w.connect.title, detail: w.connect.detail, to: "/community" },
    { tileId: "t16", title: "Similar alumni", detail: w.peers.detail, to: w.peers.to ?? "/community" },
  ];
}

export const PIXEL_LAB_ITEM: WorthALookItem = {
  tileId: "t6",
  title: "The pixel lab",
  detail: "A pixel version of the lab that alumni can walk around",
  to: "/alumni/welcome",
};

export const ASK_ME_ABOUT_SUGGESTIONS = [
  "Breaking into tech",
  "Career changes",
  "Design portfolios",
  "Grad school",
  "Moving to a new city",
  "Startups",
  "Freelancing",
] as const;

export type DaliSummary = {
  projectCount: number;
  termCount: number;
  projectNames: string[];
  roles: string[];
};

type AssignmentRow = {
  project: { id: string; name: string };
  term: { id: string; sortKey: number };
  domain: { id?: string; displayName: string };
};

export function summarizeDali(rows: readonly AssignmentRow[]): DaliSummary {
  const chronological = [...rows].sort((a, b) => a.term.sortKey - b.term.sortKey);
  const projects = new Map<string, string>();
  const terms = new Set<string>();
  const roles: string[] = [];
  for (const row of chronological) {
    projects.set(row.project.id, row.project.name);
    terms.add(row.term.id);
    if (row.domain.id !== LEGACY_DOMAIN_ID && !roles.includes(row.domain.displayName)) roles.push(row.domain.displayName);
  }
  return {
    projectCount: projects.size,
    termCount: terms.size,
    projectNames: [...projects.values()],
    roles,
  };
}

export function pluralize(n: number, one: string, many = `${one}s`): string {
  return `${n} ${n === 1 ? one : many}`;
}

export { titleCase };

export function joinRoles(roles: readonly string[]): string {
  return roles.map(titleCase).join(", then ");
}

const LINKEDIN_HANDLE_RE = /^[A-Za-z0-9\-_%\u00C0-\u024F]{3,100}$/;

export function normalizeLinkedinUrl(raw: string): string | null {
  const text = raw.trim();
  if (text === "") return "";
  const match = /^(?:(?:https?:\/\/)?(?:[a-z]{2,3}\.|www\.)?linkedin\.com\/in\/)([^/?#\s]+)\/?(?:[?#].*)?$/i.exec(text);
  const handle = match ? match[1] : text.includes("/") || text.includes(".") || text.includes(" ") ? null : text.replace(/^@/, "");
  if (!handle || !LINKEDIN_HANDLE_RE.test(handle)) return null;
  return `https://www.linkedin.com/in/${handle}/`;
}

export const LINKEDIN_SHAPE_HINT = "Use a LinkedIn profile link like linkedin.com/in/your-name.";

export const BIRTHDAY_INVALID_HINT = "That date doesn't exist. Birthdays use MM/DD/YYYY.";

export const DIETARY_OPTIONS = ["None", "Vegetarian", "Vegan", "Gluten-free"] as const;

export function parseDietary(value: string): { chips: string[]; other: string } {
  const parts = value.split(",").map((p) => p.trim()).filter(Boolean);
  const known = (DIETARY_OPTIONS as readonly string[]).filter((o) => o !== "None");
  const chips = known.filter((o) => parts.some((p) => p.toLowerCase() === o.toLowerCase()));
  const other = parts.filter((p) => !known.some((o) => o.toLowerCase() === p.toLowerCase())).join(", ");
  return { chips, other };
}

export function joinDietary(chips: readonly string[], other: string): string {
  const items = chips.filter((c) => c !== "None");
  const extra = other.trim();
  return [...items, ...(extra ? [extra] : [])].join(", ");
}

export function classTag(fullName: string, classYear: number | null): string {
  return classYear ? `${fullName} '${String(classYear).slice(-2)}` : fullName;
}

export type WorkYears = { startYear: number | null; endYear: number | null };

export function workYearsLabel({ startYear, endYear }: WorkYears): string {
  if (startYear === null && endYear === null) return "Now";
  if (endYear === null) return `${startYear} to now`;
  if (startYear === null) return `Until ${endYear}`;
  return startYear === endYear ? String(endYear) : `${startYear} to ${endYear}`;
}
