import type { RouteConfigEntry } from "@react-router/dev/routes";
import { beforeAll, describe, expect, it, vi } from "vitest";
import { type Crumb, resolveHandleTrail, resolvePageBarTrail } from "~/components/Breadcrumbs";
import { pageBarCrumbs } from "~/components/shell/page-bar-model";
import { stripAppTitle } from "~/drive/lib/page-title";
import routeConfig from "~/routes";
import { FRONT, NAMED, OTHER, PLACES, TRAILS, NO_TRAIL } from "./page-titles.table";

vi.mock("~/lib/db.server", () => ({ prisma: {} }));

type RouteModule = { handle?: unknown; meta?: (args: unknown) => { title?: string }[] | undefined };
const modules = import.meta.glob<RouteModule>(["../../**/routes/**/*.tsx", "../../routes/*.tsx"]);

const ID = "clxyzabcdefghijklmnop";
const FLAGS = { "core-term-forms": true, "onboarding-journeys": true, "infra-dashboard": true };
const NAMES = new Set([
  "title", "name", "trailLabel", "firstName", "lastName", "applicantName", "cycleName", "meetingLabel",
  "projectName", "offeringTitle", "documentName", "body", "partnerName", "section",
]);
const ABSENT = new Set([
  "kind", "view", "album", "driveCrumbs", "docLocation", "noteLocation", "driveScopes", "location", "path",
  "folders", "ownedByServiceAccount", "interviews", "reviews", "singleFeed", "iconEmoji", "projectIconEmoji",
  "hubName", "projectId",
]);

/** Loader data where every record is there and every name reads as its own field: `{title}`. */
const LOADED: unknown = new Proxy({}, {
  get: (_, key) => {
    if (key === Symbol.toPrimitive) return () => "{value}";
    if (typeof key === "symbol" || ABSENT.has(key)) return undefined;
    if (key === "id" || key === "slug") return ID;
    if (key === "myCourses") return [];
    if (key === "slot") return "level-up";
    return NAMES.has(key) ? `{${key}}` : LOADED;
  },
});

const routes = new Map<string, { path: string; files: string[] }>();
const loaded = new Map<string, RouteModule>();
const DRAWN_BY_THE_SHELL = /routes\/(layout|applicant-layout|partner-layout)\.tsx$/;

beforeAll(async () => {
  const walk = (entries: RouteConfigEntry[], base: string, parents: string[]) => {
    for (const e of entries) {
      const path = e.path ? `${base}/${e.path}` : base;
      const files = [...parents, e.file];
      if (!routes.has(e.file)) routes.set(e.file, { path: path || "/", files });
      if (e.children) walk(e.children, path, files);
    }
  };
  walk(await routeConfig, "", []);
  const needed = new Set(Object.keys(TRAILS).flatMap((key) => routes.get(key.split("?")[0]!)!.files).filter((f) => !DRAWN_BY_THE_SHELL.test(f)));
  await Promise.all([...needed].map(async (f) => loaded.set(f, await modules[`../../${f}`]!())));
}, 240_000);

function trailOf(file: string, search: string): string | null {
  const route = routes.get(file)!;
  const path = route.path.replace(/\/:\w+\?/g, "").replace(/:\w+|\*/g, ID);
  const chain = route.files.flatMap((f) => loaded.get(f) ?? []);
  const matches = chain.map((m) => ({ pathname: path, handle: m.handle, data: LOADED }));
  const portal = /^\/(portal|partner)(\/|$)/.test(path);
  const title = stripAppTitle(chain.at(-1)!.meta?.({ data: LOADED, params: {} })?.[0]?.title ?? "");
  const crumbs: Crumb[] | null = portal
    ? resolveHandleTrail(matches, search)
    : pageBarCrumbs({ path: path + search, trail: resolvePageBarTrail(matches, path, search)?.crumbs ?? [], title, flags: FLAGS });
  return crumbs && crumbs.map((c) => c.label).join(" / ");
}

const FILES = Object.keys({ ...PLACES, ...NAMED, ...FRONT, ...OTHER });

describe("page trails", () => {
  it("lists a trail for every page", () => {
    const listed = [...Object.keys(TRAILS).map((k) => k.split("?")[0]!), ...NO_TRAIL];
    expect(FILES.filter((f) => !listed.includes(f))).toEqual([]);
    expect(listed.filter((f) => !FILES.includes(f))).toEqual([]);
  });

  it("names the section, the page, its open tab and the record", () => {
    const actual: Record<string, string | null> = {};
    for (const key of Object.keys(TRAILS)) {
      const [file, query] = key.split("?") as [string, string?];
      actual[key] = trailOf(file, query ? `?${query}` : "");
    }
    expect(actual).toEqual(TRAILS);
  });

  it("writes every crumb in sentence case", () => {
    const words = Object.values(TRAILS).flatMap((t) => t.replace(/\{\w+\}/g, "x").split(" / "));
    const titled = words.filter((w) => w !== "My tasks" && /^\w+ (?:\w+ )*[A-Z][a-z]/.test(w));
    expect([...new Set(titled)]).toEqual([]);
  });
});
