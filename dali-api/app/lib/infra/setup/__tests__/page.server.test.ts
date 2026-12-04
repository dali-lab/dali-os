import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("~/lib/roles", () => ({ getUserRoles: vi.fn() }));
vi.mock("~/lib/feature-flags.server", () => ({ isFeatureEnabled: vi.fn() }));
vi.mock("../run.server", () => ({ getRunView: vi.fn() }));

import { getUserRoles } from "~/lib/roles";
import { isFeatureEnabled } from "~/lib/feature-flags.server";
import { getRunView } from "../run.server";
import { loadPageSetup } from "../page.server";

const request = new Request("http://x/projects/p1/infrastructure");

beforeEach(() => {
  vi.resetAllMocks();
  vi.mocked(getUserRoles).mockResolvedValue({ isCore: true } as never);
  vi.mocked(isFeatureEnabled).mockResolvedValue(true);
  vi.mocked(getRunView).mockResolvedValue(null);
});

describe("loadPageSetup", () => {
  it("gives Core the project's latest run when infra-setup is on", async () => {
    vi.mocked(getRunView).mockResolvedValue({ id: "run1" } as never);
    expect(await loadPageSetup("p1", "u1", request)).toEqual({ run: { id: "run1" } });
    expect(getRunView).toHaveBeenCalledWith({ projectId: "p1" });
    expect(vi.mocked(isFeatureEnabled).mock.calls[0][0]).toBe("infra-setup");
  });

  it("gives Core an empty setup when the project has no run", async () => {
    expect(await loadPageSetup("p1", "u1", request)).toEqual({ run: null });
  });

  it("is null for anyone who isn't Core", async () => {
    vi.mocked(getUserRoles).mockResolvedValue({ isCore: false } as never);
    expect(await loadPageSetup("p1", "u1", request)).toBeNull();
    expect(getRunView).not.toHaveBeenCalled();
  });

  it("is null while the infra-setup flag is off", async () => {
    vi.mocked(isFeatureEnabled).mockResolvedValue(false);
    expect(await loadPageSetup("p1", "u1", request)).toBeNull();
    expect(getRunView).not.toHaveBeenCalled();
  });
});
