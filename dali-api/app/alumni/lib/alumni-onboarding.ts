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

export function withoutStudentAddresses<T extends { options: { address: string }[]; preselected: string | null }>(
  data: T,
): T {
  const options = data.options.filter((o) => !isStudentAddress(o.address));
  const preselected = data.preselected && !isStudentAddress(data.preselected) ? data.preselected : null;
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

const BLOCK_CHOICES = AUTH_TILES.filter((t) => t.motif !== "solid" && t.motif !== "loose");

export function blockIdFor(userId: string): string {
  let h = 0;
  for (const ch of userId) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  return BLOCK_CHOICES[h % BLOCK_CHOICES.length].id;
}

export function blockById(id: string): AuthTile {
  return AUTH_TILES.find((t) => t.id === id) ?? BLOCK_CHOICES[0];
}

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

export function titleCase(label: string): string {
  return label
    .split(/\s+/)
    .filter(Boolean)
    .map((w) => (w === w.toLowerCase() ? w.charAt(0).toUpperCase() + w.slice(1) : w))
    .join(" ");
}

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
