import { describe, expect, it } from "vitest";
import {
  FEATURE_FLAGS,
  evaluateFlag,
  evaluateVariant,
  isFeatureFlagKey,
  type FeatureFlagDef,
} from "../feature-flags";
import type { UserRoles } from "../roles";

const noRoles: UserRoles = {
  isLabMember: true,
  isCurrentMember: true,
  isCore: false,
  isAdmin: false,
  isDomainLead: false,
  isInstructor: false,
  isInterviewer: false,
  hasAlumniView: false,
  isStaff: false,
  canViewForms: false,
  canViewStaffing: false,
};

const coreRoles: UserRoles = { ...noRoles, isCore: true };

const base = { enabled: true, everyone: false, roles: [] as string[], userIds: [] as string[] };

describe("evaluateFlag", () => {
  it("is off for everyone when the master switch is off, even with targets", () => {
    const config = { ...base, enabled: false, everyone: true, roles: ["isCore"], userIds: ["u1"] };
    expect(evaluateFlag(config, "u1", coreRoles)).toBe(false);
  });

  it("is on for everyone when enabled + everyone", () => {
    expect(evaluateFlag({ ...base, everyone: true }, "u1", noRoles)).toBe(true);
  });

  it("matches an explicit user in the allowlist", () => {
    expect(evaluateFlag({ ...base, userIds: ["u1"] }, "u1", noRoles)).toBe(true);
    expect(evaluateFlag({ ...base, userIds: ["u1"] }, "u2", noRoles)).toBe(false);
  });

  it("matches a held role", () => {
    expect(evaluateFlag({ ...base, roles: ["isCore"] }, "u1", coreRoles)).toBe(true);
    expect(evaluateFlag({ ...base, roles: ["isCore"] }, "u1", noRoles)).toBe(false);
  });

  it("is off when enabled but no target matches", () => {
    expect(evaluateFlag({ ...base, roles: ["isAdmin"], userIds: ["u2"] }, "u1", coreRoles)).toBe(false);
  });

  it("ignores unknown role keys on a stale row", () => {
    expect(evaluateFlag({ ...base, roles: ["isWizard"] }, "u1", coreRoles)).toBe(false);
  });
});

describe("evaluateVariant", () => {
  const def: FeatureFlagDef = {
    key: "some-variant-flag",
    label: "Some variant flag",
    description: "",
    variants: [
      { value: "classic", label: "Current home", description: "" },
      { value: "search", label: "Search-first", description: "" },
      { value: "calendar", label: "Calendar", description: "" },
    ],
    defaultVariant: "search",
  };

  it("is null when the flag doesn't target the user — the caller decides", () => {
    expect(evaluateVariant(def, { ...base, userIds: ["u1"], variant: "calendar" }, "u2", noRoles))
      .toBe(null);
    expect(evaluateVariant(def, { ...base, enabled: false, everyone: true }, "u1", noRoles))
      .toBe(null);
  });

  it("returns the chosen option to a targeted user", () => {
    expect(evaluateVariant(def, { ...base, everyone: true, variant: "calendar" }, "u1", noRoles))
      .toBe("calendar");
    expect(evaluateVariant(def, { ...base, roles: ["isCore"], variant: "classic" }, "u1", coreRoles))
      .toBe("classic");
  });

  it("falls back to the registry default when the row names no option", () => {
    expect(evaluateVariant(def, { ...base, everyone: true, variant: null }, "u1", noRoles))
      .toBe("search");
  });

  it("falls back when the row names an option the registry has dropped", () => {
    expect(evaluateVariant(def, { ...base, everyone: true, variant: "retired" }, "u1", noRoles))
      .toBe("search");
  });
});

describe("refer-a-partner flag", () => {
  it("seeds on for everyone so the live /refer page keeps working until an operator turns it off", () => {
    const def = FEATURE_FLAGS.find((f) => f.key === "refer-a-partner");
    expect(def).toMatchObject({ defaultEnabled: true, defaultEveryone: true });
  });
});

describe("slides-collab", () => {
  it("is no longer a flag: live editing is on for everyone", () => {
    expect(FEATURE_FLAGS.some((f) => (f.key as string) === "slides-collab")).toBe(false);
    expect(isFeatureFlagKey("slides-collab")).toBe(false);
  });

  it("leaves drive-slides and slides-live in place", () => {
    expect(FEATURE_FLAGS.some((f) => f.key === "drive-slides")).toBe(true);
    expect(FEATURE_FLAGS.some((f) => f.key === "slides-live")).toBe(true);
  });
});

describe("slides-live", () => {
  it("is registered and ships off", () => {
    const flag = FEATURE_FLAGS.find((f) => f.key === "slides-live") as FeatureFlagDef | undefined;
    expect(flag).toBeDefined();
    expect(flag!.defaultEnabled).toBeUndefined();
    expect(flag!.defaultEveryone).toBeUndefined();
  });
});
