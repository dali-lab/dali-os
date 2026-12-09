import { describe, it, expect, beforeEach, vi } from "vitest";

vi.mock("~/lib/feature-flags.server", () => ({ isFeatureEnabled: vi.fn() }));
vi.mock("~/lib/roles", () => ({ getUserRoles: vi.fn() }));

import { isFeatureEnabled } from "~/lib/feature-flags.server";
import { getUserRoles } from "~/lib/roles";
import { simpleFilingEnabled } from "~/calendar/lib/simple-filing.server";

beforeEach(() => {
  vi.resetAllMocks();
  vi.mocked(getUserRoles).mockResolvedValue({ isCore: false } as never);
});

describe("simpleFilingEnabled", () => {
  it("asks the meeting-notes-simple-filing flag for this user with their roles", async () => {
    vi.mocked(isFeatureEnabled).mockResolvedValue(true);
    const request = new Request("http://localhost/");

    expect(await simpleFilingEnabled("u1", request)).toBe(true);
    expect(isFeatureEnabled).toHaveBeenCalledWith("meeting-notes-simple-filing", "u1", { isCore: false }, request);
  });

  it("is off when the flag is", async () => {
    vi.mocked(isFeatureEnabled).mockResolvedValue(false);

    expect(await simpleFilingEnabled("u1")).toBe(false);
  });
});
