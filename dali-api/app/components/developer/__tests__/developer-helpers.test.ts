import { describe, expect, it } from "vitest";
import { curlExample, daysUntil, expiryNote } from "~/components/developer/format";
import { toggleEvent } from "~/components/developer/EventPicker";
import { disabledNote, eventSummary } from "~/components/developer/WebhooksSection";
import { deliveryNote, deliveryTone } from "~/components/developer/DeliveriesTable";
import type { DeliveryRowDTO } from "~/lib/webhook-detail.server";

const NOW = new Date("2026-12-04T12:00:00Z").getTime();
const day = 86_400_000;

describe("expiryNote", () => {
  it("warns inside the reminder week", () => {
    expect(expiryNote(new Date(NOW + 6 * day).toISOString(), "America/New_York", NOW)).toEqual({ text: "Expires in 6 days", soon: true });
    expect(expiryNote(new Date(NOW + 7 * day).toISOString(), "America/New_York", NOW).soon).toBe(true);
    expect(expiryNote(new Date(NOW + 0.2 * day).toISOString(), "America/New_York", NOW)).toEqual({ text: "Expires today", soon: true });
  });

  it("shows the date further out", () => {
    expect(expiryNote("2027-03-14T12:00:00Z", "America/New_York", NOW)).toEqual({ text: "Expires Mar 14, 2027", soon: false });
  });

  it("counts whole days up", () => {
    expect(daysUntil(new Date(NOW + 1.1 * day).toISOString(), NOW)).toBe(2);
  });
});

describe("curlExample", () => {
  it("calls a tool on the given host with the key from the environment", () => {
    const example = curlExample("https://os.dali.dartmouth.edu");
    expect(example).toContain("DALI=https://os.dali.dartmouth.edu");
    expect(example).toContain("$DALI/api/v1/tools/list_my_tasks");
    expect(example).toContain('Authorization: Bearer $DALI_KEY');
    expect(example).not.toContain("dali_pat_");
  });
});

describe("toggleEvent", () => {
  it("adds once and removes", () => {
    expect(toggleEvent(["a"], "b", true)).toEqual(["a", "b"]);
    expect(toggleEvent(["a", "b"], "b", true)).toEqual(["a", "b"]);
    expect(toggleEvent(["a", "b"], "a", false)).toEqual(["b"]);
  });
});

describe("eventSummary", () => {
  it("names up to two events then counts the rest", () => {
    expect(eventSummary(["Task created"])).toBe("Task created");
    expect(eventSummary(["Task created", "Task status changed"])).toBe("Task created, Task status changed");
    expect(eventSummary(["A", "B", "C", "D"])).toBe("A, B and 2 more");
  });
});

describe("disabledNote", () => {
  it("says why a webhook is off", () => {
    expect(disabledNote({ disabledReason: "failures", disabledAt: "2026-12-02T15:00:00Z", consecutiveFailures: 20 }, "America/New_York")).toBe(
      "Stopped Dec 2 after 20 failed deliveries",
    );
    expect(disabledNote({ disabledReason: "manual", disabledAt: "2026-12-02T15:00:00Z", consecutiveFailures: 0 }, "America/New_York")).toBe(
      "Turned off Dec 2",
    );
    expect(disabledNote({ disabledReason: "owner_offboarded", disabledAt: null, consecutiveFailures: 0 }, "America/New_York")).toBe(
      "Turned off because its owner left the lab",
    );
  });
});

function delivery(over: Partial<DeliveryRowDTO>): DeliveryRowDTO {
  return {
    id: "d",
    status: "delivered",
    attempts: 1,
    lastStatusCode: 200,
    lastError: null,
    durationMs: 30,
    createdAt: "2026-12-04T10:00:00Z",
    deliveredAt: "2026-12-04T10:00:01Z",
    eventType: "task.status.changed",
    eventLabel: "Task status changed",
    entityType: "Task",
    entityId: "tsk_8f2k",
    data: {},
    ...over,
  };
}

describe("deliveries", () => {
  it("colours the dot by how it went", () => {
    expect(deliveryTone(delivery({}))).toBe("done");
    expect(deliveryTone(delivery({ attempts: 3 }))).toBe("waiting");
    expect(deliveryTone(delivery({ status: "pending", attempts: 1 }))).toBe("waiting");
    expect(deliveryTone(delivery({ status: "gave_up", attempts: 5 }))).toBe("stopped");
  });

  it("explains retries and gave-up deliveries, and marks test events", () => {
    expect(deliveryNote(delivery({}))).toBe("Task tsk_8f2k");
    expect(deliveryNote(delivery({ attempts: 4 }))).toBe("Task tsk_8f2k · Retried 3 times, then delivered");
    expect(deliveryNote(delivery({ status: "gave_up", attempts: 5 }))).toBe("Task tsk_8f2k · Gave up after 5 tries");
    expect(deliveryNote(delivery({ eventType: "webhook.test" }))).toBe("Sent by you");
  });
});
