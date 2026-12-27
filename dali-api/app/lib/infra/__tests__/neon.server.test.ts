import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  flattenConsumption,
  getConsumption,
  getNeonInventory,
  getProjectQuota,
  grantProjectAccess,
  inviteOrgCollaborators,
  listOrgInvitationEmails,
  listOrgMembers,
  listProjectGrants,
  NeonOperationError,
  pollOperations,
  revokeProjectAccess,
  setProjectQuota,
} from "../neon.server";

const fetchMock = vi.fn();

beforeEach(() => {
  process.env.INFRA_NEON_API_KEY = "test-key";
  vi.stubGlobal("fetch", fetchMock);
});

afterEach(() => {
  vi.unstubAllGlobals();
  fetchMock.mockReset();
});

const json = (body: unknown) => new Response(JSON.stringify(body), { status: 200 });
const urls = () => fetchMock.mock.calls.map((c) => new URL(c[0] as string));

describe("flattenConsumption", () => {
  it("emits one sample per metric per bucket, keyed by the bucket start", () => {
    expect(
      flattenConsumption([
        {
          project_id: "np-a",
          branch_id: "br-1",
          periods: [
            {
              period_plan: "launch",
              period_start: "2026-10-01T00:00:00Z",
              consumption: [
                { timeframe_start: "2026-10-24T00:00:00Z", metrics: [{ metric_name: "compute_unit_seconds", value: 60 }] },
                { timeframe_start: "2026-10-25T00:00:00Z", metrics: [{ metric_name: "compute_unit_seconds", value: 30 }] },
              ],
            },
          ],
        },
      ]),
    ).toEqual([
      { projectId: "np-a", branchId: "br-1", metric: "compute_unit_seconds", value: 60, at: "2026-10-24T00:00:00Z", plan: "launch" },
      { projectId: "np-a", branchId: "br-1", metric: "compute_unit_seconds", value: 30, at: "2026-10-25T00:00:00Z", plan: "launch" },
    ]);
  });

  it("falls back to the period start when a bucket has no start", () => {
    const [s] = flattenConsumption([
      { project_id: "np-a", periods: [{ period_start: "2026-10-01T00:00:00Z", consumption: [{ metrics: [{ metric_name: "m", value: 1 }] }] }] },
    ]);
    expect(s).toMatchObject({ at: "2026-10-01T00:00:00Z", branchId: null, plan: null });
  });

  it("skips unnamed metrics", () => {
    expect(
      flattenConsumption([
        { project_id: "np-a", periods: [{ period_start: "2026-10-01T00:00:00Z", consumption: [{ metrics: [{ value: 1 }] }] }] },
      ]),
    ).toEqual([]);
  });
});

describe("getConsumption", () => {
  const opts = {
    orgId: "org-dali-1",
    scope: "projects" as const,
    granularity: "daily" as const,
    from: "2026-10-01T00:00:00.000Z",
    to: "2026-10-25T12:00:00.000Z",
  };
  const page = (id: string, cursor?: string) =>
    json({
      projects: [{ project_id: id, periods: [{ period_start: "2026-10-01T00:00:00Z", consumption: [{ timeframe_start: "2026-10-01T00:00:00Z", metrics: [{ metric_name: "compute_unit_seconds", value: 1 }] }] }] }],
      ...(cursor ? { pagination: { cursor } } : {}),
    });

  it("asks for every project metric at the requested granularity", async () => {
    fetchMock.mockResolvedValueOnce(page("np-a"));
    await getConsumption(opts);
    const u = urls()[0];
    expect(u.pathname).toBe("/api/v2/consumption_history/v2/projects");
    expect(u.searchParams.get("granularity")).toBe("daily");
    expect(u.searchParams.get("metrics")!.split(",")).toHaveLength(8);
    expect(u.searchParams.get("metrics")).toContain("extra_branches_month");
  });

  it("follows the cursor until it stops changing", async () => {
    fetchMock
      .mockResolvedValueOnce(page("np-a", "c1"))
      .mockResolvedValueOnce(page("np-b", "c2"))
      .mockResolvedValueOnce(page("np-c", "c2"));
    const out = await getConsumption(opts);
    expect(out.map((s) => s.projectId)).toEqual(["np-a", "np-b", "np-c"]);
    expect(urls().map((u) => u.searchParams.get("cursor"))).toEqual([null, "c1", "c2"]);
  });

  it("stops at a page with no cursor", async () => {
    fetchMock.mockResolvedValueOnce(page("np-a"));
    await getConsumption(opts);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("bounds the number of pages", async () => {
    let n = 0;
    fetchMock.mockImplementation(async () => page(`np-${n}`, `c${++n}`));
    await getConsumption(opts);
    expect(fetchMock).toHaveBeenCalledTimes(10);
  });

  it("reads branches with the branch metrics and project ids", async () => {
    fetchMock.mockResolvedValueOnce(json({ branches: [] }));
    await getConsumption({ ...opts, scope: "branches", granularity: "monthly", projectIds: ["np-a", "np-b"] });
    const u = urls()[0];
    expect(u.pathname).toBe("/api/v2/consumption_history/v2/branches");
    expect(u.searchParams.get("project_ids")).toBe("np-a,np-b");
    expect(u.searchParams.get("metrics")).not.toContain("extra_branches_month");
    expect(u.searchParams.get("metrics")).not.toContain("snapshot_storage_bytes_month");
  });

  it("throws on an API error so callers can treat it as no usage", async () => {
    fetchMock.mockResolvedValueOnce(new Response("plan", { status: 403 }));
    await expect(getConsumption(opts)).rejects.toThrow("403");
  });
});

describe("getNeonInventory", () => {
  it("records the org plan", async () => {
    fetchMock.mockImplementation(async (url: string) =>
      url.includes("/organizations/") ? json({ plan: "launch" }) : json({ projects: [] }),
    );
    expect(await getNeonInventory("org-dali-1")).toEqual({ orgId: "org-dali-1", plan: "launch", projects: [] });
  });

  it("still sweeps when the plan can't be read", async () => {
    fetchMock.mockImplementation(async (url: string) =>
      url.includes("/organizations/") ? new Response("", { status: 404 }) : json({ projects: [] }),
    );
    expect((await getNeonInventory("org-dali-1")).plan).toBeNull();
  });
});

describe("getNeonInventory degraded reads", () => {
  it("logs a project whose branches or endpoints can't be read and keeps it with empty lists", async () => {
    const error = vi.spyOn(console, "error").mockImplementation(() => {});
    fetchMock.mockImplementation(async (url: string) => {
      const path = new URL(url).pathname;
      if (path.endsWith("/projects")) return json({ projects: [{ id: "np-a", name: "Trails" }] });
      if (path.includes("/organizations/")) return json({ plan: "launch" });
      return new Response("", { status: 500 });
    });
    const inv = await getNeonInventory("org");
    expect(inv.projects[0]).toMatchObject({ id: "np-a", branches: [], endpoints: [] });
    expect(error.mock.calls.map((c) => [c[0], c[1]])).toEqual([
      ["infra neon branches read failed", "np-a"],
      ["infra neon endpoints read failed", "np-a"],
    ]);
    error.mockRestore();
  });

  it("logs a plan that can't be read", async () => {
    const error = vi.spyOn(console, "error").mockImplementation(() => {});
    fetchMock.mockImplementation(async (url: string) =>
      url.includes("/organizations/") ? new Response("", { status: 404 }) : json({ projects: [] }),
    );
    await getNeonInventory("org-dali-1");
    expect(error.mock.calls[0].slice(0, 2)).toEqual(["infra neon plan read failed", "org-dali-1"]);
    error.mockRestore();
  });
});

describe("setProjectQuota", () => {
  const project = (quota?: Record<string, number>) => json({ project: { id: "np-a", settings: quota ? { quota } : {} } });
  const patchBody = () => JSON.parse((fetchMock.mock.calls[1][1] as RequestInit).body as string);

  it("sends every quota, keeping limits the caller didn't change", async () => {
    fetchMock
      .mockResolvedValueOnce(project({ active_time_seconds: 3600, written_data_bytes: 5e9, compute_time_seconds: 100 }))
      .mockResolvedValueOnce(json({ operations: [] }));
    await setProjectQuota("np-a", { compute_time_seconds: 7200 });
    expect(urls()[1].pathname).toBe("/api/v2/projects/np-a");
    expect((fetchMock.mock.calls[1][1] as RequestInit).method).toBe("PATCH");
    expect(patchBody()).toEqual({
      project: {
        settings: {
          quota: {
            active_time_seconds: 3600,
            compute_time_seconds: 7200,
            written_data_bytes: 5e9,
            data_transfer_bytes: 0,
            logical_size_bytes: 0,
          },
        },
      },
    });
  });

  it("clears a limit set to 0", async () => {
    fetchMock.mockResolvedValueOnce(project({ logical_size_bytes: 1e9 })).mockResolvedValueOnce(json({ operations: [] }));
    await setProjectQuota("np-a", { logical_size_bytes: 0 });
    expect(patchBody().project.settings.quota.logical_size_bytes).toBe(0);
  });

  it("treats a project with no quota as all unlimited", async () => {
    fetchMock.mockResolvedValueOnce(project()).mockResolvedValueOnce(json({ operations: [] }));
    await setProjectQuota("np-a", { data_transfer_bytes: 2e9 });
    expect(patchBody().project.settings.quota).toEqual({
      active_time_seconds: 0,
      compute_time_seconds: 0,
      written_data_bytes: 0,
      data_transfer_bytes: 2e9,
      logical_size_bytes: 0,
    });
  });

  it("doesn't patch when the current quota can't be read", async () => {
    fetchMock.mockResolvedValueOnce(new Response("", { status: 500 }));
    await expect(setProjectQuota("np-a", { compute_time_seconds: 1 })).rejects.toThrow("500");
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });
});

describe("pollOperations", () => {
  const op = (status: string, extra: Record<string, string> = {}) => json({ operation: { id: "op1", status, ...extra } });

  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it("resolves once every operation finishes", async () => {
    fetchMock.mockResolvedValueOnce(op("running")).mockResolvedValueOnce(op("finished"));
    const done = pollOperations("np-a", [{ id: "op1" }]);
    await vi.advanceTimersByTimeAsync(2000);
    await expect(done).resolves.toBeUndefined();
    expect(urls()[0].pathname).toBe("/api/v2/projects/np-a/operations/op1");
  });

  it("throws when an operation fails, naming the action and Neon's error", async () => {
    fetchMock.mockResolvedValueOnce(op("failed", { action: "delete_timeline", error: "branch is protected" }));
    const done = pollOperations("np-a", [{ id: "op1" }]);
    const assertion = expect(done).rejects.toThrow(new NeonOperationError("Neon couldn't finish delete_timeline: branch is protected"));
    await vi.advanceTimersByTimeAsync(1000);
    await assertion;
  });

  it("returns at the deadline when an operation is still running", async () => {
    fetchMock.mockResolvedValue(op("running"));
    const done = pollOperations("np-a", [{ id: "op1" }], 3000);
    await vi.advanceTimersByTimeAsync(4000);
    await expect(done).resolves.toBeUndefined();
  });
});

describe("branch size", () => {
  it("maps logical_size and leaves it null when the list omits it", async () => {
    fetchMock.mockImplementation(async (url: string) => {
      const path = new URL(url).pathname;
      if (path.endsWith("/projects")) return json({ projects: [{ id: "np-a", name: "Trails" }] });
      if (path.endsWith("/branches")) return json({ branches: [{ id: "br-1", name: "production", default: true, logical_size: 121e6 }, { id: "br-2", name: "dev" }] });
      return json({});
    });
    const inv = await getNeonInventory("org");
    expect(inv.projects[0].branches.map((b) => b.logicalSizeBytes)).toEqual([121e6, null]);
  });
});

describe("getProjectQuota", () => {
  it("reads the current limits", async () => {
    fetchMock.mockResolvedValueOnce(json({ project: { settings: { quota: { compute_time_seconds: 3600000, logical_size_bytes: 0 } } } }));
    expect(await getProjectQuota("np-a")).toMatchObject({ computeTimeSeconds: 3600000, logicalSizeBytes: null });
  });
});

describe("org access", () => {
  const body = (i = 0) => JSON.parse((fetchMock.mock.calls[i][1] as RequestInit).body as string);

  it("lists members with lowercased emails and roles", async () => {
    fetchMock.mockResolvedValueOnce(json({ members: [{ member: { role: "admin" }, user: { email: "Ada@Example.edu" } }, { member: {}, user: {} }] }));
    expect(await listOrgMembers("org")).toEqual([{ email: "ada@example.edu", role: "admin" }]);
    expect(urls()[0].pathname).toBe("/api/v2/organizations/org/members");
  });

  it("lists pending invitation emails", async () => {
    fetchMock.mockResolvedValueOnce(json({ invitations: [{ email: "Alan@Example.edu" }] }));
    expect(await listOrgInvitationEmails("org")).toEqual(["alan@example.edu"]);
  });

  it("invites emails as collaborators, and sends nothing for an empty list", async () => {
    await inviteOrgCollaborators("org", []);
    expect(fetchMock).not.toHaveBeenCalled();
    fetchMock.mockResolvedValueOnce(json({}));
    await inviteOrgCollaborators("org", ["ada@example.edu"]);
    expect(urls()[0].pathname).toBe("/api/v2/organizations/org/invitations");
    expect(body()).toEqual({ invitations: [{ email: "ada@example.edu", role: "collaborator" }] });
  });

  it("lists active grants and skips revoked ones", async () => {
    fetchMock.mockResolvedValueOnce(
      json({ project_permissions: [{ id: "perm-1", granted_to_email: "Ada@Example.edu" }, { id: "perm-2", granted_to_email: "x@example.edu", revoked_at: "2026-11-01" }] }),
    );
    expect(await listProjectGrants("np-a")).toEqual([{ id: "perm-1", email: "ada@example.edu" }]);
  });

  it("grants and revokes per database", async () => {
    fetchMock.mockResolvedValue(json({}));
    await grantProjectAccess("np-a", "ada@example.edu");
    await revokeProjectAccess("np-a", "perm-1");
    expect(urls().map((u) => u.pathname)).toEqual(["/api/v2/projects/np-a/permissions", "/api/v2/projects/np-a/permissions/perm-1"]);
    expect((fetchMock.mock.calls[0][1] as RequestInit).method).toBe("POST");
    expect(body()).toEqual({ email: "ada@example.edu" });
    expect((fetchMock.mock.calls[1][1] as RequestInit).method).toBe("DELETE");
  });
});
