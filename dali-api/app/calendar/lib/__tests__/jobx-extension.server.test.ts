import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("~/lib/db.server", () => ({ prisma: { event: { findFirst: vi.fn() } } }));
vi.mock("~/lib/events/emit.server", () => ({
  emit: vi.fn(),
  memberActor: (userId: string) => ({ kind: "member", userId }),
  withEvents: vi.fn((fn: (tx: unknown) => unknown) => fn({})),
}));

import { prisma } from "~/lib/db.server";
import { emit } from "~/lib/events/emit.server";
import { recordExtensionConnected } from "~/calendar/lib/jobx-extension.server";

const findFirst = prisma.event.findFirst as unknown as ReturnType<typeof vi.fn>;
const req = (mode?: string) =>
  new Request("http://localhost/api/timesheets/export", { headers: mode ? { "Sec-Fetch-Mode": mode } : {} });

beforeEach(() => {
  vi.clearAllMocks();
  findFirst.mockResolvedValue(null);
});

describe("recordExtensionConnected", () => {
  it("records the first connection for the member", async () => {
    await recordExtensionConnected("u1", req("cors"));
    expect(emit).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({
        type: "timesheet.extension.connected",
        entityId: "u1",
        actor: { kind: "member", userId: "u1" },
        data: { userId: "u1" },
      }),
    );
  });

  it("records it only once", async () => {
    findFirst.mockResolvedValue({ id: "e1" });
    await recordExtensionConnected("u1", req());
    expect(emit).not.toHaveBeenCalled();
  });

  it("ignores the export opened in a browser tab", async () => {
    await recordExtensionConnected("u1", req("navigate"));
    expect(findFirst).not.toHaveBeenCalled();
    expect(emit).not.toHaveBeenCalled();
  });

  it("doesn't fail the export when recording fails", async () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    findFirst.mockRejectedValue(new Error("db down"));
    await expect(recordExtensionConnected("u1", req())).resolves.toBeUndefined();
    expect(log).toHaveBeenCalled();
    log.mockRestore();
  });
});
