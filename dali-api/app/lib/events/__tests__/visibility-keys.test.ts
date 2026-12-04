import { describe, expect, it, vi } from "vitest";

vi.mock("~/lib/db.server", () => {
  const deep = (): unknown =>
    new Proxy(function () {}, {
      get: (_t, key) => (key === "then" ? undefined : deep()),
      apply: () => Promise.resolve(null),
    });
  return { prisma: deep(), Prisma: {} };
});

import { VISIBILITY } from "../visibility.server";
import { visibilityCacheKey } from "../visibility-keys";
import type { EventRow, VisibilityRule } from "../types";

const request = new Request("http://x");

function probeRow(reads: Set<string>, over: Partial<EventRow> = {}): EventRow {
  const data = new Proxy(
    {},
    {
      get(_t, key) {
        if (typeof key === "string") reads.add(key);
        return undefined;
      },
      has(_t, key) {
        if (typeof key === "string") reads.add(key);
        return false;
      },
    },
  );
  return {
    id: "e1",
    type: "x",
    entityType: "Application",
    entityId: "x1",
    actorId: "other",
    actorKind: "member",
    data,
    occurredAt: new Date(0),
    position: 1n,
    ...over,
  };
}

describe("visibility rules and the cache key", () => {
  it.each(Object.entries(VISIBILITY))("%s declares keyFields for every data field it reads", async (name, rule) => {
    const reads = new Set<string>();
    for (const entityType of ["Application", "Interview", "Task", "Page"]) {
      await rule(probeRow(reads, { entityType }), { userId: "viewer" }, request).catch(() => {});
    }
    const declared = new Set(rule.keyFields ?? []);
    const undeclared = [...reads].filter((f) => !declared.has(f));
    expect(undeclared, `${name} reads data.${undeclared.join(", data.")} without keyFields`).toEqual([]);
  });

  it("makes the key differ when a declared field differs, and ignore fields that are not declared", () => {
    const base = { entityType: "Application", entityId: "a", actorId: "u" };
    const rule: VisibilityRule = Object.assign(async () => true, { keyFields: ["cycleId"] });
    const k = (data: unknown, check = rule) => visibilityCacheKey("r", check, { ...base, data });
    expect(k({ cycleId: "c1" })).not.toBe(k({ cycleId: "c2" }));
    expect(k({ cycleId: "c1", other: 1 })).toBe(k({ cycleId: "c1", other: 2 }));
    expect(k(null)).toBe(k({}));
    const plain: VisibilityRule = async () => true;
    expect(k({ cycleId: "c1" }, plain)).toBe(k({ cycleId: "c2" }, plain));
  });
});
