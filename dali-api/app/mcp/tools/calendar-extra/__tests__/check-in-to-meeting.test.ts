import { describe, it, expect, beforeEach, vi } from "vitest";

vi.mock("~/mcp/registry", () => {
  class McpError extends Error {
    status: number;
    constructor(message: string, status = 400) {
      super(message);
      this.name = "McpError";
      this.status = status;
    }
  }
  class McpNotFoundError extends McpError {
    constructor(message = "Not found") { super(message, 404); this.name = "McpNotFoundError"; }
  }
  class McpForbiddenError extends McpError {
    constructor(message = "Forbidden") { super(message, 403); this.name = "McpForbiddenError"; }
  }
  class McpInvalidError extends McpError {
    constructor(message = "Invalid params") { super(message, 400); this.name = "McpInvalidError"; }
  }
  return { McpError, McpNotFoundError, McpForbiddenError, McpInvalidError };
});
vi.mock("~/calendar/lib/attendance-write.server", () => ({ selfCheckIn: vi.fn() }));

import { selfCheckIn } from "~/calendar/lib/attendance-write.server";
import { runCheckInToMeeting } from "~/mcp/tools/calendar-extra/check-in-to-meeting";

beforeEach(() => {
  vi.clearAllMocks();
});

describe("check_in_to_meeting", () => {
  it("checks the caller in through the shared self check-in path", async () => {
    vi.mocked(selfCheckIn).mockResolvedValue({ kind: "ok", changed: true });
    expect(await runCheckInToMeeting("u1", { meetingId: "m1" })).toEqual({ ok: true });
    expect(selfCheckIn).toHaveBeenCalledWith("m1", "u1");
  });

  it("is ok on a repeat check-in", async () => {
    vi.mocked(selfCheckIn).mockResolvedValue({ kind: "ok", changed: false });
    expect(await runCheckInToMeeting("u1", { meetingId: "m1" })).toEqual({ ok: true });
  });

  it("throws McpNotFoundError for a missing meeting or one without self check-in", async () => {
    vi.mocked(selfCheckIn).mockResolvedValue({ kind: "not_found" });
    await expect(runCheckInToMeeting("u1", { meetingId: "m1" })).rejects.toMatchObject({ name: "McpNotFoundError" });
  });

  it("throws McpForbiddenError when the window has closed", async () => {
    vi.mocked(selfCheckIn).mockResolvedValue({ kind: "closed" });
    await expect(runCheckInToMeeting("u1", { meetingId: "m1" })).rejects.toMatchObject({
      name: "McpForbiddenError",
      message: "Check-in window has closed",
    });
  });

  it("throws McpInvalidError with the reason otherwise", async () => {
    vi.mocked(selfCheckIn).mockResolvedValue({ kind: "invalid", error: "This meeting doesn't have a scheduled time yet" });
    await expect(runCheckInToMeeting("u1", { meetingId: "m1" })).rejects.toMatchObject({
      name: "McpInvalidError",
      message: "This meeting doesn't have a scheduled time yet",
    });
  });
});
