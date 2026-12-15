import { describe, expect, expectTypeOf, it } from "vitest";
import type { AuditAction } from "../audit-actions";
import type { AuditEvent } from "../audit";
import type { ClaimedActionsOf, ClaimedAuditAction } from "../events/registry";

describe("logAuditEvent action type", () => {
  it("is every audit action except the ones an event claims", () => {
    expectTypeOf<AuditEvent["action"]>().toEqualTypeOf<Exclude<AuditAction, ClaimedAuditAction>>();
  });

  it("rejects an action an event claims", () => {
    type Claimed = ClaimedActionsOf<{ a: { audit: { action: "role.change" } }; b: { audit: false } }>;
    type Accepted = Exclude<AuditAction, Claimed>;
    const ok: Accepted = "login.failure";
    // @ts-expect-error a claimed action no longer compiles
    const bad: Accepted = "role.change";
    expect([ok, bad]).toHaveLength(2);
  });
});
