import { beforeEach, describe, expect, it, vi } from "vitest";

const h = vi.hoisted(() => ({ listEvents: vi.fn() }));

vi.mock("~/lib/db.server", () => ({ prisma: {} }));
vi.mock("~/lib/events/list.server", async () => {
  class EventsInputError extends Error {
    status = 400 as const;
  }
  return { listEvents: h.listEvents, EventsInputError, MAX_LIST_LIMIT: 500 };
});

import { EventsInputError } from "~/lib/events/list.server";
import { McpInvalidError } from "../../errors";
import { findRegistryTool } from "../../registry";
import { LIST_EVENTS_TOOL, runListEvents } from "../list-events";

const request = new Request("http://x");
const ctx = { user: { id: "u1" }, request } as never;

beforeEach(() => vi.clearAllMocks());

describe("list_events", () => {
  it("is a read-scope tool in the registry", () => {
    expect(LIST_EVENTS_TOOL.requiredScope).toBe("mcp:read");
    expect(findRegistryTool("list_events")?.def.name).toBe("list_events");
    expect(LIST_EVENTS_TOOL.inputSchema.additionalProperties).toBe(false);
  });

  it("lists as the caller with the request and passes the input through", async () => {
    h.listEvents.mockResolvedValue({ events: [], next: "5" });
    const out = await runListEvents(ctx, { after: "3", types: ["task.status.changed"], limit: 10 });
    expect(out).toEqual({ events: [], next: "5" });
    expect(h.listEvents).toHaveBeenCalledWith({
      viewer: { userId: "u1" },
      after: "3",
      types: ["task.status.changed"],
      limit: 10,
      request,
    });
  });

  it("passes no cursor when omitted", async () => {
    h.listEvents.mockResolvedValue({ events: [], next: "0" });
    await runListEvents(ctx, {});
    expect(h.listEvents.mock.calls[0]![0].after).toBeUndefined();
  });

  it("turns a bad cursor into an invalid-input error", async () => {
    h.listEvents.mockRejectedValue(new EventsInputError("after must be a position"));
    await expect(runListEvents(ctx, { after: "x" })).rejects.toBeInstanceOf(McpInvalidError);
  });

  it("lets other failures through", async () => {
    h.listEvents.mockRejectedValue(new Error("db down"));
    await expect(runListEvents(ctx, {})).rejects.toThrow("db down");
  });
});
