import { describe, expect, it } from "vitest";
import { AREA_LABELS, listEventGroups } from "~/lib/webhooks/event-catalog.server";
import { EVENT_AREAS, EVENTS } from "~/lib/events/registry";

describe("event catalog", () => {
  it("labels every area", () => {
    for (const area of EVENT_AREAS) expect(AREA_LABELS[area], area).toBeTruthy();
  });

  it("groups every registered event except the system test event, with no empty groups", () => {
    const groups = listEventGroups();
    const listed = groups.flatMap((g) => g.events.map((e) => e.type)).sort();
    expect(listed).toEqual(Object.keys(EVENTS).filter((t) => EVENTS[t as keyof typeof EVENTS].area !== "system").sort());
    expect(groups.every((g) => g.events.length > 0)).toBe(true);
    expect(groups.some((g) => g.area === "system")).toBe(false);
  });

  it("uses the registry's labels", () => {
    const projects = listEventGroups().find((g) => g.area === "projects");
    expect(projects?.events).toContainEqual({ type: "task.status.changed", label: "Task status changed" });
  });
});
