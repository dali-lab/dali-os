import { describe, expect, it, vi, beforeEach } from "vitest";

vi.mock("~/lib/db.server");
vi.mock("~/booking/lib/links.server", () => ({ listHostLinks: vi.fn() }));

import { listHostLinks } from "~/booking/lib/links.server";
import { BOOKING_TOOLS, LIST_MY_BOOKING_LINKS_DEF, runListMyBookingLinks } from "~/mcp/tools/booking";
import { REGISTRY_TOOLS } from "~/mcp/registry";
import type { McpCtx } from "~/mcp/registry";

const ctx = { user: { id: "u1" }, scopes: ["mcp:read"], request: new Request("http://x") } as unknown as McpCtx;

beforeEach(() => vi.clearAllMocks());

describe("list_my_booking_links", () => {
  it("is a read tool, gated by the booking-links flag, and registered", () => {
    expect(LIST_MY_BOOKING_LINKS_DEF.requiredScope).toBe("mcp:read");
    expect(BOOKING_TOOLS[0].featureFlag).toBe("booking-links");
    expect(REGISTRY_TOOLS.some((t) => t.def.name === "list_my_booking_links" && t.featureFlag === "booking-links")).toBe(true);
  });

  it("returns only the caller's links, in a narrow shape", async () => {
    vi.mocked(listHostLinks).mockResolvedValue([
      {
        id: "l1",
        slug: "general",
        title: "General meeting",
        kind: "OneOnOne",
        durations: [30],
        audience: "AnyoneWithLink",
        listed: false,
        pausedAt: "2026-12-01T00:00:00.000Z",
        upcomingCount: 2,
        nextBookingAt: "2026-12-08T15:00:00.000Z",
        url: "https://os.example/book/ada/general",
        roomId: "secret-room",
        windows: [],
      },
    ] as never);
    const out = await runListMyBookingLinks(ctx);
    expect(listHostLinks).toHaveBeenCalledWith("u1");
    expect(out).toEqual({
      links: [
        {
          id: "l1",
          title: "General meeting",
          slug: "general",
          url: "https://os.example/book/ada/general",
          kind: "OneOnOne",
          durations: [30],
          audience: "AnyoneWithLink",
          listed: false,
          paused: true,
          upcomingBookings: 2,
          nextBookingAt: "2026-12-08T15:00:00.000Z",
        },
      ],
    });
  });
});
