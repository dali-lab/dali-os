import { describe, it, expect } from "vitest";
import {
  ADMIN_SECTIONS,
  adminTrail,
  sectionByKey,
  sectionLanding,
  visibleTabs,
} from "~/admin/adminNav";
import { LEGACY_REDIRECTS, resolveLegacyRedirect } from "~/lib/legacy-redirects";

const accounts = sectionByKey("accounts")!;
const platform = sectionByKey("platform")!;
const reconcile = sectionByKey("reconcile")!;

describe("visibleTabs", () => {
  it("hides admin-only tabs from Core members", () => {
    expect(visibleTabs(accounts, false).map((t) => t.key)).toEqual(["security"]);
    expect(visibleTabs(accounts, true).map((t) => t.key)).toEqual(["users", "security", "service-accounts"]);
  });

  it("hides every tab of an admin-only section from Core members", () => {
    for (const key of ["hire-setup", "reconcile"]) {
      expect(visibleTabs(sectionByKey(key)!, false)).toEqual([]);
      expect(visibleTabs(sectionByKey(key)!, true).map((t) => t.key)).toEqual([key]);
    }
  });

  it("lists the Platform tabs for admins", () => {
    expect(visibleTabs(platform, true).map((t) => t.key)).toEqual(["jobs", "flags"]);
  });

  it("gives Infrastructure its own section with its own count", () => {
    const infrastructure = sectionByKey("infrastructure")!;
    expect(infrastructure.path).toBe("/admin/infrastructure");
    expect(infrastructure.alert).toBe("infrastructure");
    expect(sectionLanding(infrastructure, false)).toBe("/admin/infrastructure");
  });
});

describe("sectionLanding", () => {
  it("opens a section on the first tab this viewer can reach", () => {
    expect(sectionLanding(accounts, true)).toBe("/admin/accounts/users");
    expect(sectionLanding(accounts, false)).toBe("/admin/accounts/security");
  });

  it("has nowhere to land a Core member in payroll", () => {
    expect(sectionLanding(reconcile, false)).toBeNull();
  });
});

describe("adminTrail", () => {
  const labels = (active: string) => adminTrail(active).map((c) => c.label);

  it("reads Admin › Section › Tab on a tab page", () => {
    expect(labels("outbox")).toEqual(["Admin", "Messaging", "Outbox"]);
  });

  it("puts the two payroll pages under Payroll, which opens the first", () => {
    const payroll = [{ label: "Admin", to: "/admin" }, { label: "Payroll", to: "/admin/payroll/hire-setup" }];
    expect(adminTrail("reconcile")).toEqual([...payroll, { label: "Reconcile", to: "/admin/payroll/reconcile" }]);
    expect(adminTrail("hire-setup")).toEqual([...payroll, { label: "Hire setup", to: "/admin/payroll/hire-setup" }]);
  });

  it("stops at the section for a single-tab section", () => {
    expect(labels("onboarding")).toEqual(["Admin", "Onboarding"]);
    expect(labels("rooms")).toEqual(["Admin", "Rooms"]);
  });

  it("links every crumb, with no menus", () => {
    expect(adminTrail("jobs")).toEqual([
      { label: "Admin", to: "/admin" },
      { label: "Platform", to: "/admin/platform" },
      { label: "Jobs", to: "/admin/platform/jobs" },
    ]);
  });

  it("yields a lone root crumb for an unknown key, which the shell hides", () => {
    expect(labels("members")).toEqual(["Admin"]);
  });
});

describe("legacy admin URLs", () => {
  it("forwards every retired page to a tab that exists", () => {
    const tabs = new Set(ADMIN_SECTIONS.flatMap((s) => s.sections.map((t) => t.to)));
    const retired = LEGACY_REDIRECTS.filter(
      (r) => r.path.startsWith("admin/") && typeof r.to === "string" && r.to.startsWith("/admin"),
    );
    expect(retired.length).toBeGreaterThan(10);
    for (const r of retired) {
      if (r.to === "/admin") continue;
      expect(tabs.has(r.to as string) || r.to === "/admin/rooms", `${r.path} -> ${r.to}`).toBe(true);
    }
  });

  it("forwards an activity detail page and tolerates a trailing slash", () => {
    expect(resolveLegacyRedirect("/admin/activities/abc123")?.to).toBe("/admin/onboarding/abc123");
    expect(resolveLegacyRedirect("/admin/jobs/")?.to).toBe("/admin/platform/jobs");
  });

  it("leaves unknown paths alone", () => {
    expect(resolveLegacyRedirect("/admin/members")).toBeNull();
  });
});
