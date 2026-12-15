import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("~/lib/auth", () => ({ requireLabMemberSession: vi.fn() }));
vi.mock("~/lib/roles", () => ({ getUserRoles: vi.fn() }));
vi.mock("~/lib/terms", () => ({ resolveTermFilter: vi.fn() }));
vi.mock("~/lib/feature-flags.server", () => ({ isFeatureEnabled: vi.fn() }));
vi.mock("~/drive/lib/drive-scope-args.server", () => ({ buildDriveScopeArgs: vi.fn() }));
vi.mock("~/drive/lib/drive-scopes.server", () => ({ loadDriveScopeContents: vi.fn() }));
vi.mock("~/drive/lib/drive-hub.server", () => ({ loadItemTagIds: vi.fn() }));

import { requireLabMemberSession } from "~/lib/auth";
import { getUserRoles } from "~/lib/roles";
import { resolveTermFilter } from "~/lib/terms";
import { isFeatureEnabled } from "~/lib/feature-flags.server";
import { buildDriveScopeArgs } from "~/drive/lib/drive-scope-args.server";
import { loadDriveScopeContents } from "~/drive/lib/drive-scopes.server";
import { loadItemTagIds } from "~/drive/lib/drive-hub.server";
import { loader } from "~/routes/api.drive.scope";

const ARGS = { marker: "args" };
const lab = { id: "lab", label: "Lab-wide", items: [{ id: "d1", title: "Handbook", can: { view: true, edit: true, organize: true, delete: true, share: true } }] };
const get = (query = "?scope=lab") =>
  loader({ request: new Request(`http://localhost/api/drive/scope${query}`) } as never) as Promise<Response>;

beforeEach(() => {
  vi.resetAllMocks();
  vi.mocked(requireLabMemberSession).mockResolvedValue({ ok: true, auth: { user: { sub: "u1" } } } as never);
  vi.mocked(getUserRoles).mockResolvedValue({ isCore: false } as never);
  vi.mocked(resolveTermFilter).mockResolvedValue({ isAll: false, termId: "t1" } as never);
  vi.mocked(isFeatureEnabled).mockResolvedValue(false);
  vi.mocked(buildDriveScopeArgs).mockResolvedValue(ARGS as never);
  vi.mocked(loadDriveScopeContents).mockResolvedValue([lab] as never);
  vi.mocked(loadItemTagIds).mockResolvedValue({ d1: ["tag1"] });
});

describe("GET /api/drive/scope", () => {
  it("returns a drive's items, each with what the viewer can do, and their tags", async () => {
    const body = await (await get()).json();
    expect(body.scopes).toEqual([lab]);
    expect(body.scopes[0].items[0].can).toMatchObject({ edit: true });
    expect(body.itemTagIds).toEqual({ d1: ["tag1"] });
    expect(loadDriveScopeContents).toHaveBeenCalledWith(ARGS, ["lab"]);
    expect(buildDriveScopeArgs).toHaveBeenCalledWith(expect.objectContaining({ isCore: false, termId: "t1" }));
  });

  it("loads several drives in one request, up to a cap", async () => {
    await get("?scope=lab,core,projects");
    expect(vi.mocked(loadDriveScopeContents).mock.calls[0][1]).toEqual(["lab", "core", "projects"]);
    await get(`?scope=${Array.from({ length: 40 }, (_, i) => `s${i}`).join(",")}`);
    expect(vi.mocked(loadDriveScopeContents).mock.calls[1][1]).toHaveLength(12);
  });

  it("answers 404 for a drive the viewer cannot see, loading nothing", async () => {
    vi.mocked(loadDriveScopeContents).mockResolvedValue([]);
    const res = await get("?scope=core");
    expect(res.status).toBe(404);
    expect(await res.json()).toEqual({ error: "Drive not found" });
    expect(loadItemTagIds).not.toHaveBeenCalled();
  });

  it("answers 400 without a drive", async () => {
    expect((await get("")).status).toBe(400);
    expect((await get("?scope=,")).status).toBe(400);
    expect(loadDriveScopeContents).not.toHaveBeenCalled();
  });

  it("drops the term gate under All terms and passes the viewer's Core role", async () => {
    vi.mocked(resolveTermFilter).mockResolvedValue({ isAll: true, termId: "ignored" } as never);
    vi.mocked(getUserRoles).mockResolvedValue({ isCore: true } as never);
    await get();
    expect(buildDriveScopeArgs).toHaveBeenCalledWith(expect.objectContaining({ isCore: true, termId: null }));
  });

  it("passes the auth failure through before reading anything", async () => {
    const denied = new Response("no", { status: 401 });
    vi.mocked(requireLabMemberSession).mockResolvedValue({ ok: false, response: denied } as never);
    expect(await get()).toBe(denied);
    expect(buildDriveScopeArgs).not.toHaveBeenCalled();
  });

  it("names item owners only with the Drive spaces flag on", async () => {
    await get();
    expect(vi.mocked(buildDriveScopeArgs).mock.calls[0][0]).toMatchObject({ withOwners: false });
    vi.mocked(isFeatureEnabled).mockResolvedValue(true);
    await get();
    expect(vi.mocked(buildDriveScopeArgs).mock.calls[1][0]).toMatchObject({ withOwners: true });
    expect(isFeatureEnabled).toHaveBeenCalledWith("drive-spaces", "u1", expect.anything(), expect.anything());
  });
});
