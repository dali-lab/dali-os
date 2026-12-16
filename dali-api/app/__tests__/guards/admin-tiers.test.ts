import { describe, expect, it } from "vitest";
import { type HandlerAccess, type Tier, firstGate, handlerAccess } from "./lib/access";
import { routeModules } from "./lib/routes";
import { ADMIN_TIERS, type AdminTier } from "./admin-tiers.table";

const TABLE = "app/__tests__/guards/admin-tiers.table.ts";
const GUIDE = "See /docs/contributing/security-guards (app/docs/pages/contributing/security-guards.md).";

function inAdminArea(file: string, paths: string[]): boolean {
  return (
    file.startsWith("admin/routes/") ||
    /(^|\/)routes\/admin\./.test(file) ||
    paths.some((path) => /^\/(admin|api\/admin|internal)(\/|\.|$)/.test(path))
  );
}

const CHECKED: Tier[] = ["portal", "scoped", "labMember", "currentMember", "core", "admin", "signature", "apiKey", "secret"];

/** The tiers a handler tests, with the one it tests first in front. */
function checksOf(access: HandlerAccess): string {
  const gate = firstGate(access.reach);
  const rest = CHECKED.filter((tier) => access.tiers.includes(tier) && tier !== gate);
  return [...(gate ? [gate] : []), ...rest].join(", ");
}

const NEEDS: Record<AdminTier, (access: HandlerAccess) => boolean> = {
  Admin: (a) => a.tiers.includes("admin"),
  Core: (a) => a.tiers.includes("core"),
  "Core or domain lead": (a) => a.tiers.includes("core") && a.tiers.includes("scoped"),
  "secret or Admin": (a) => a.tiers.includes("secret") && a.tiers.includes("admin"),
  "signed in": (a) => a.tiers.includes("authenticated") && checksOf(a) === "",
  public: (a) => !a.tiers.includes("authenticated") && checksOf(a) === "",
};

const actual = new Map<string, HandlerAccess>();
for (const [file, paths] of await routeModules()) {
  if (!inAdminArea(file, paths)) continue;
  for (const kind of ["loader", "action"] as const) {
    const access = handlerAccess(file, kind);
    if (access) actual.set(access.key, access);
  }
}

describe("admin area access tiers", () => {
  it("finds the admin area", () => {
    expect(actual.size).toBeGreaterThan(60);
    expect(actual.has("jobs/routes/internal.jobs.tick.ts#action")).toBe(true);
    expect(actual.has("rooms/routes/admin.rooms.tsx#loader")).toBe(true);
  });

  it("lists every admin handler in the tier table", () => {
    const missing = [...actual.keys()].filter((key) => !Object.hasOwn(ADMIN_TIERS, key)).sort();
    expect(
      missing.map((key) => `"${key}": { tier: ?, checks: "${checksOf(actual.get(key)!)}" }`),
      [
        `These admin handlers are not in ${TABLE}.`,
        "Add a row for each one, with the tier that should reach it. The checks shown are what the code tests today.",
        "An admin route that only Admin should reach must call isAdmin before it reads or writes anything.",
        GUIDE,
      ].join("\n"),
    ).toEqual([]);
  });

  it("has no table row for a handler that is gone", () => {
    const gone = Object.keys(ADMIN_TIERS).filter((key) => !actual.has(key));
    expect(gone, `These handlers no longer exist or left the admin area. Remove them from ${TABLE}.`).toEqual([]);
    const keys = Object.keys(ADMIN_TIERS);
    expect(keys, `Keep ${TABLE} sorted by key.`).toEqual([...keys].sort());
  });

  it("matches the checks each handler makes", () => {
    const drifted = [...actual]
      .filter(([key]) => Object.hasOwn(ADMIN_TIERS, key))
      .filter(([key, access]) => ADMIN_TIERS[key].checks !== checksOf(access))
      .map(([key, access]) => `${key}: table says "${ADMIN_TIERS[key].checks}", code checks "${checksOf(access)}"`);
    expect(
      drifted,
      [
        "The access checks in these admin handlers changed.",
        "If the change loosened the route by mistake, put the check back.",
        `If it is intended, update the row in ${TABLE} (both tier and checks) so the change is reviewed.`,
        GUIDE,
      ].join("\n"),
    ).toEqual([]);
  });

  it("declares a tier each handler actually checks", () => {
    const wrong = [...actual]
      .filter(([key]) => Object.hasOwn(ADMIN_TIERS, key))
      .filter(([key, access]) => !NEEDS[ADMIN_TIERS[key].tier](access))
      .map(([key, access]) => `${key}: declared "${ADMIN_TIERS[key].tier}", code checks "${checksOf(access)}"`);
    expect(
      wrong,
      `These rows in ${TABLE} declare a tier the handler does not check. Fix the handler or the row.\n${GUIDE}`,
    ).toEqual([]);
  });
});
