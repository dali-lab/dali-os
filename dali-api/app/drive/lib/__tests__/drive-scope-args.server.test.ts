import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("~/drive/lib/drive-hub.server", () => ({
  loadProjectWorkspaceGroups: vi.fn(),
  loadEducationWorkspaces: vi.fn(),
}));

import { loadEducationWorkspaces, loadProjectWorkspaceGroups } from "~/drive/lib/drive-hub.server";
import { buildDriveScopeArgs } from "~/drive/lib/drive-scope-args.server";

const AUTH = { user: { sub: "u1" } } as never;
const request = new Request("http://localhost/drive");

beforeEach(() => {
  vi.resetAllMocks();
  vi.mocked(loadProjectWorkspaceGroups).mockResolvedValue({ mine: [{ key: "p1" }], others: [{ key: "p2" }] } as never);
  vi.mocked(loadEducationWorkspaces).mockResolvedValue([{ key: "o1" }] as never);
});

describe("buildDriveScopeArgs", () => {
  it("names the viewer's own projects, the others, and their courses", async () => {
    expect(await buildDriveScopeArgs({ auth: AUTH, isCore: true, termId: "t1", request })).toEqual({
      auth: AUTH,
      projectWorkspaces: [{ key: "p1" }],
      otherProjectWorkspaces: [{ key: "p2" }],
      educationWorkspaces: [{ key: "o1" }],
      canManageAgreements: true,
      isCore: true,
      request,
      withOwners: false,
    });
    expect(loadProjectWorkspaceGroups).toHaveBeenCalledWith({ userId: "u1", isCore: true, termId: "t1" });
  });

  it("does not give a non-Core viewer agreement authoring", async () => {
    expect((await buildDriveScopeArgs({ auth: AUTH, isCore: false, termId: null, request })).canManageAgreements).toBe(false);
  });

  it("asks for owner names only when the spaces layout is on", async () => {
    expect((await buildDriveScopeArgs({ auth: AUTH, isCore: false, termId: null, request, withOwners: true })).withOwners).toBe(true);
  });
});
