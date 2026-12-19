import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("~/lib/feature-flags.server", () => ({ isFeatureEnabled: vi.fn() }));

import { isFeatureEnabled } from "~/lib/feature-flags.server";
import type { UserRoles } from "~/lib/roles";
import { canEnterPixelLab } from "../pixel-lab-access.server";

const roles = (r: Partial<UserRoles>) => ({ isLabMember: true, hasAlumniView: false, ...r }) as UserRoles;

beforeEach(() => vi.mocked(isFeatureEnabled).mockReset());

describe("canEnterPixelLab", () => {
  it("always lets alumni in, without checking the flag", async () => {
    expect(await canEnterPixelLab("u1", roles({ hasAlumniView: true }))).toBe(true);
    expect(isFeatureEnabled).not.toHaveBeenCalled();
  });

  it("lets current members in only while the pixel-lab-members flag is on for them", async () => {
    vi.mocked(isFeatureEnabled).mockResolvedValueOnce(true);
    expect(await canEnterPixelLab("u1", roles({}))).toBe(true);
    expect(isFeatureEnabled).toHaveBeenCalledWith("pixel-lab-members", "u1", expect.objectContaining({ hasAlumniView: false }), undefined);
    vi.mocked(isFeatureEnabled).mockResolvedValueOnce(false);
    expect(await canEnterPixelLab("u1", roles({}))).toBe(false);
  });

  it("keeps out anyone who isn't a lab member", async () => {
    vi.mocked(isFeatureEnabled).mockResolvedValue(true);
    expect(await canEnterPixelLab("u1", roles({ isLabMember: false, hasAlumniView: true }))).toBe(false);
  });
});
