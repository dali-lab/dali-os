import { describe, expect, it, vi } from "vitest";

vi.mock("~/lib/db.server");

import { auditActionsOf, resolveAuditActions } from "../audit-spec";
import { eventDef } from "../registry";

describe("resolveAuditActions", () => {
  it("returns the fixed action of a plain claim", () => {
    expect(resolveAuditActions({ action: "role.change" }, {})).toEqual(["role.change"]);
  });

  it("returns nothing when the event claims no audit", () => {
    expect(resolveAuditActions(false, {})).toEqual([]);
    expect(auditActionsOf(false)).toEqual([]);
  });

  it("picks the action keyed by a scalar data field", () => {
    const audit = { field: "kind", actions: { a: "role.change", b: "cycle.status" } } as const;
    expect(resolveAuditActions(audit, { kind: "b" })).toEqual(["cycle.status"]);
    expect(resolveAuditActions(audit, { kind: "other" })).toEqual([]);
    expect(resolveAuditActions(audit, {})).toEqual([]);
    expect(resolveAuditActions(audit, { kind: "toString" })).toEqual([]);
  });

  it("picks every action keyed by the members of an array field", () => {
    const audit = { field: "fields", actions: { a: "role.change", b: "cycle.status" } } as const;
    expect(resolveAuditActions(audit, { fields: ["x", "a", "b"] })).toEqual(["role.change", "cycle.status"]);
    expect(resolveAuditActions(audit, { fields: ["x"] })).toEqual([]);
  });

  it("lists every action a keyed claim can write", () => {
    expect(auditActionsOf({ field: "k", actions: { a: "role.change", b: "cycle.status" } })).toEqual(["role.change", "cycle.status"]);
  });
});

describe("registry audit resolvers", () => {
  it.each([
    ["partnerVisible", "page.partner-visibility"],
    ["publicVisible", "page.public-visibility"],
    ["profileVisible", "note.visibility"],
  ])("document.visibility_changed audits %s as %s", (field, action) => {
    expect(resolveAuditActions(eventDef("document.visibility_changed").audit, { field, value: true })).toEqual([action]);
  });

  it("file.updated audits only a partner visibility change", () => {
    const audit = eventDef("file.updated").audit;
    expect(resolveAuditActions(audit, { fields: ["title", "partnerVisible"] })).toEqual(["projectFile.partner-visibility"]);
    expect(resolveAuditActions(audit, { fields: ["title"] })).toEqual([]);
  });
});
