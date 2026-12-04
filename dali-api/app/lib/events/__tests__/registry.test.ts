import { describe, expect, it, vi } from "vitest";

vi.mock("~/lib/db.server");

import { AREA_EVENTS, EVENTS, eventDef, isEventType, type ClaimedActionsOf } from "../registry";
import { EVENT_AREAS } from "../types";
import { VISIBILITY } from "../visibility.server";
import { AUDIT_ACTIONS } from "~/lib/audit-actions";
import { expectTypeOf } from "vitest";

describe("event registry", () => {
  it("has an area file for every declared area", () => {
    expect(Object.keys(AREA_EVENTS).sort()).toEqual([...EVENT_AREAS].sort());
  });

  it("never defines the same key in two areas", () => {
    const keys = Object.values(AREA_EVENTS).flatMap((defs) => Object.keys(defs));
    const dupes = keys.filter((k, i) => keys.indexOf(k) !== i);
    expect(dupes).toEqual([]);
    expect(Object.keys(EVENTS)).toHaveLength(keys.length);
  });

  it("keeps each event in the area file that matches its area", () => {
    for (const [area, defs] of Object.entries(AREA_EVENTS)) {
      for (const [key, def] of Object.entries(defs)) expect([key, def.area]).toEqual([key, area]);
    }
  });

  it("points every visibility key at a rule", () => {
    const missing = Object.entries(EVENTS).filter(([, def]) => !(def.visibility in VISIBILITY));
    expect(missing.map(([key]) => key)).toEqual([]);
  });

  it("only claims audit actions that exist", () => {
    for (const def of Object.values(EVENTS)) {
      if (def.audit) expect(AUDIT_ACTIONS).toContain(def.audit.action);
    }
  });

  it("claims each audit action from at most one event", () => {
    const claimed = Object.values(EVENTS).flatMap((def) => (def.audit ? [def.audit.action] : []));
    expect(claimed.filter((a, i) => claimed.indexOf(a) !== i)).toEqual([]);
  });

  it("registers the system test event and the task status event", () => {
    expect(eventDef("webhook.test")).toMatchObject({ area: "system", visibility: "owner-only" });
    expect(eventDef("task.status.changed")).toMatchObject({ area: "projects", entity: "Task", visibility: "task", audit: false });
  });

  it("recognises only registered types", () => {
    expect(isEventType("task.status.changed")).toBe(true);
    expect(isEventType("toString")).toBe(false);
    expect(isEventType("nope")).toBe(false);
  });

  it("validates a payload through the def's schema", () => {
    const schema = eventDef("task.status.changed").data;
    expect(schema.safeParse({ from: "Todo", to: "Done", projectId: "p1" }).success).toBe(true);
    expect(schema.safeParse({ from: "Todo" }).success).toBe(false);
  });
});

describe("ClaimedActionsOf", () => {
  it("collects the audit actions of defs that claim one", () => {
    type Defs = { a: { audit: { action: "role.change" } }; b: { audit: false }; c: { audit: { action: "cycle.status" } } };
    expectTypeOf<ClaimedActionsOf<Defs>>().toEqualTypeOf<"role.change" | "cycle.status">();
  });

  it("is never when nothing claims an action", () => {
    expectTypeOf<ClaimedActionsOf<{ a: { audit: false } }>>().toEqualTypeOf<never>();
  });
});
