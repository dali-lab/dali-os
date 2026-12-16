import { describe, expect, it } from "vitest";
import {
  AUTHENTICATION_HELPERS,
  AUTHORIZATION_HELPERS,
  CREDENTIAL_HELPERS,
  type HandlerAccess,
  type Tier,
  handlerAccess,
  strongest,
  unexplainedGuards,
} from "./lib/access";
import { routeModules } from "./lib/routes";
import { appSourceFiles, diffAgainstBaseline, isSortedUnique, readAppFile } from "./lib/source";
import { ANY_ACCOUNT_HANDLERS, PUBLIC_HANDLERS } from "./route-access.allowlist";
import baseline from "./route-access.baseline.json";

const GUIDE = "See /docs/contributing/security-guards (app/docs/pages/contributing/security-guards.md).";

const handlers: HandlerAccess[] = [];
for (const [file] of await routeModules()) {
  for (const kind of ["loader", "action"] as const) {
    const access = handlerAccess(file, kind);
    if (access) handlers.push(access);
  }
}
const byKey = new Map(handlers.map((handler) => [handler.key, handler]));
const publicKeys = PUBLIC_HANDLERS.flatMap((group) => group.handlers);
const anyAccountKeys = ANY_ACCOUNT_HANDLERS.flatMap((group) => group.handlers);
const allowed = new Set([...publicKeys, ...anyAccountKeys]);

function withTier(tier: Tier): string[] {
  return handlers.filter((handler) => strongest(handler.tiers) === tier).map((handler) => handler.key);
}

function describeHandler(key: string): string {
  const unexplained = unexplainedGuards(byKey.get(key)!.reach);
  return unexplained.length > 0 ? `${key}  (calls ${unexplained.join(", ")}, which no table in lib/access.ts explains)` : key;
}

describe("route access", () => {
  it("reads every route module registered in routes.ts", () => {
    expect(handlers.length).toBeGreaterThan(700);
    expect(strongest(byKey.get("admin/routes/admin.payroll.tsx#loader")!.tiers)).toBe("admin");
    expect(strongest(byKey.get("routes/api.mobile.me.ts#loader")!.tiers)).toBe("labMember");
    expect(strongest(byKey.get("public-api/routes/api.v1.public.partner-meeting-requests.ts#action")!.tiers)).toBe("apiKey");
  });

  it("has no handler without an access check, outside the public allowlist", () => {
    const unguarded = withTier("none").filter((key) => !allowed.has(key));
    expect(
      unguarded.map(describeHandler),
      [
        "These route handlers read or write app data without calling any access helper, so anyone on the internet can reach them.",
        "Fix: start the handler with requireAuth and the helper for who should get in (isLabMemberSession, guardFeatureOutsideAlumniView, isCore, isAdmin, or the feature's own access helper).",
        "If the route is meant to be public, add it to PUBLIC_HANDLERS in app/__tests__/guards/route-access.allowlist.ts with the reason it is safe.",
        GUIDE,
      ].join("\n"),
    ).toEqual([]);
  });

  it("has no new handler that checks sign-in and nothing else", () => {
    const signedInOnly = withTier("authenticated").filter((key) => !allowed.has(key));
    const { added } = diffAgainstBaseline(signedInOnly, baseline);
    expect(
      added.map(describeHandler),
      [
        "These route handlers call requireAuth and no helper that decides who may get in.",
        "Anyone can make an account at the sign-up page, so requireAuth alone lets in everyone on the internet.",
        "Fix: add the membership, role or record-access helper the route needs (isLabMemberSession, guardFeatureOutsideAlumniView, isCore, isAdmin, getPageAccess, requireProjectEditAccess, ...).",
        "If the route checks access with a helper this test does not know, add that helper to AUTHORIZATION_HELPERS in app/__tests__/guards/lib/access.ts.",
        "If every account is meant to get in, add the route to ANY_ACCOUNT_HANDLERS in app/__tests__/guards/route-access.allowlist.ts with the reason.",
        "Do not add it to route-access.baseline.json: that file only shrinks.",
        GUIDE,
      ].join("\n"),
    ).toEqual([]);
  });

  it("keeps the baseline free of handlers that are now guarded", () => {
    const signedInOnly = withTier("authenticated").filter((key) => !allowed.has(key));
    const { fixed } = diffAgainstBaseline(signedInOnly, baseline);
    expect(
      fixed,
      "These handlers now check access, are allowlisted, or are gone. Remove them from app/__tests__/guards/route-access.baseline.json.",
    ).toEqual([]);
    expect(isSortedUnique(baseline), "Keep route-access.baseline.json sorted, with no repeats.").toBe(true);
  });

  it("keeps the allowlists free of handlers that no longer need them", () => {
    const stalePublic = publicKeys.filter((key) => {
      const handler = byKey.get(key);
      return !handler || !["none", "authenticated"].includes(strongest(handler.tiers));
    });
    const staleAnyAccount = anyAccountKeys.filter((key) => {
      const handler = byKey.get(key);
      return !handler || strongest(handler.tiers) !== "authenticated";
    });
    expect(
      [...stalePublic, ...staleAnyAccount],
      "These handlers are gone or now check access themselves. Remove them from app/__tests__/guards/route-access.allowlist.ts.",
    ).toEqual([]);
    expect(new Set([...publicKeys, ...anyAccountKeys]).size, "A handler is listed twice in route-access.allowlist.ts.").toBe(
      publicKeys.length + anyAccountKeys.length,
    );
    for (const group of [...PUBLIC_HANDLERS, ...ANY_ACCOUNT_HANDLERS]) {
      expect(group.reason.length, "Every allowlist group needs a reason.").toBeGreaterThan(20);
    }
  });

  it("only trusts helpers that exist", () => {
    const names = [...AUTHENTICATION_HELPERS, ...Object.keys(AUTHORIZATION_HELPERS), ...Object.keys(CREDENTIAL_HELPERS)];
    const source = appSourceFiles()
      .filter((file) => /\.server\.ts$|(^|\/)lib\//.test(file))
      .map(readAppFile)
      .join("\n");
    const missing = names.filter((name) => !new RegExp(`(function|const)\\s+${name}\\b`).test(source));
    expect(
      missing,
      "These helpers are listed in app/__tests__/guards/lib/access.ts but no longer exist. Remove or rename them there.",
    ).toEqual([]);
  });
});
