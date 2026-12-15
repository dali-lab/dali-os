import { beforeEach, describe, expect, it, vi } from "vitest";

const access = vi.hoisted(() => vi.fn());
vi.mock("~/calendar/lib/tracked-edit.server", () => ({ trackedEditAccess: access }));

import { cancelsInGoogle } from "~/calendar/lib/tracked-cancel.server";

const tracked = { id: "m1", googleEventOrigin: "Tracked" as const, externalEventId: "evt1" };

beforeEach(() => access.mockReset());

describe("cancelsInGoogle", () => {
  it("is true for a tracked meeting the viewer can edit in Google", async () => {
    access.mockResolvedValue({ editable: true });
    expect(await cancelsInGoogle(tracked, "u1", false)).toBe(true);
  });

  it("is false when the viewer can't edit it, or asked to stop tracking, without asking Google", async () => {
    access.mockResolvedValue({ editable: false, message: "no" });
    expect(await cancelsInGoogle(tracked, "u1", false)).toBe(false);
    access.mockClear();
    expect(await cancelsInGoogle(tracked, "u1", true)).toBe(false);
    expect(access).not.toHaveBeenCalled();
  });

  it("is false for a meeting DALI OS owns", async () => {
    expect(await cancelsInGoogle({ ...tracked, googleEventOrigin: "Created" }, "u1", false)).toBe(false);
    expect(access).not.toHaveBeenCalled();
  });
});
