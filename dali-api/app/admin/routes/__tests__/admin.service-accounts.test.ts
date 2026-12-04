import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("~/lib/db.server", () => ({ prisma: {} }));
vi.mock("~/lib/auth", () => ({ requireAuth: vi.fn() }));
vi.mock("~/lib/roles", () => ({ isAdmin: vi.fn() }));
vi.mock("~/lib/login-next", () => ({ redirectToLogin: vi.fn(() => new Response(null, { status: 302 })) }));
const accounts = vi.hoisted(() => ({ createServiceAccount: vi.fn(), updateServiceAccount: vi.fn() }));
vi.mock("~/lib/service-accounts.server", () => ({
  ...accounts,
  SERVICE_ACCOUNT_POLICIES: ["member_read", "project", "public_site"],
}));
const panel = vi.hoisted(() => ({ loadServiceAccountRows: vi.fn(), loadServiceAccountFormOptions: vi.fn() }));
vi.mock("~/lib/service-account-panel.server", () => ({
  ...panel,
  policyLabel: (policy: string, project: string | null) => `${policy}:${project}`,
}));
const dev = vi.hoisted(() => ({ loadDeveloperPanel: vi.fn() }));
vi.mock("~/lib/developer-panel.server", () => dev);
const intents = vi.hoisted(() => ({ runDeveloperIntent: vi.fn(), errorResponse: vi.fn() }));
vi.mock("~/lib/developer-intents.server", () => intents);

import { requireAuth } from "~/lib/auth";
import { isAdmin } from "~/lib/roles";
import { BadRequestError, NotFoundError } from "~/lib/http-error";
import { action as listAction, loader as listLoader } from "~/admin/routes/admin.service-accounts";
import { action as detailAction, loader as detailLoader } from "~/admin/routes/admin.service-accounts.$id";

const args = (request: Request, params: Record<string, string> = {}) => ({ request, params, context: {} }) as never;
const get = () => new Request("http://localhost/admin/accounts/service-accounts");
const post = (fields: Record<string, string>) =>
  new Request("http://localhost/admin/accounts/service-accounts", { method: "POST", body: new URLSearchParams(fields) });

const row = { id: "sa1", name: "Lab kiosk", policy: "member_read", projectName: null };

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(requireAuth).mockResolvedValue({ ok: true, user: { sub: "admin-1" } } as never);
  vi.mocked(isAdmin).mockResolvedValue(true);
  panel.loadServiceAccountRows.mockResolvedValue([row]);
  panel.loadServiceAccountFormOptions.mockResolvedValue({ members: [], projects: [] });
});

describe("service accounts list", () => {
  it("sends signed-out visitors to sign in and everyone but admins home, without loading accounts", async () => {
    vi.mocked(requireAuth).mockResolvedValue({ ok: false } as never);
    expect(((await listLoader(args(get()))) as Response).status).toBe(302);
    vi.mocked(requireAuth).mockResolvedValue({ ok: true, user: { sub: "core-1" } } as never);
    vi.mocked(isAdmin).mockResolvedValue(false);
    const refused = (await listLoader(args(get()))) as Response;
    expect(refused.headers.get("Location")).toBe("/");
    expect(panel.loadServiceAccountRows).not.toHaveBeenCalled();
  });

  it("loads the accounts and form options for an admin", async () => {
    const result = (await listLoader(args(get()))) as { accounts: unknown[]; isAdmin: boolean };
    expect(result.accounts).toEqual([row]);
    expect(result.isAdmin).toBe(true);
    expect(panel.loadServiceAccountRows).toHaveBeenCalledWith("admin-1");
  });

  it("refuses to create unless the actor is an admin", async () => {
    vi.mocked(isAdmin).mockResolvedValue(false);
    const res = (await listAction(args(post({ intent: "create" })))) as { init: { status: number } };
    expect(res.init.status).toBe(403);
    expect(accounts.createServiceAccount).not.toHaveBeenCalled();
  });

  it("creates the account and opens its page", async () => {
    accounts.createServiceAccount.mockResolvedValue({ id: "sa9", userId: "u9" });
    const res = (await listAction(
      args(post({ intent: "create", name: "Atlas bot", description: "Posts standups", policy: "project", projectId: "p1", responsibleUserId: "u2" })),
    )) as Response;
    expect(accounts.createServiceAccount).toHaveBeenCalledWith(
      expect.objectContaining({
        actorUserId: "admin-1",
        name: "Atlas bot",
        description: "Posts standups",
        policy: "project",
        projectId: "p1",
        responsibleUserId: "u2",
      }),
    );
    expect(res.headers.get("Location")).toBe("/admin/accounts/service-accounts/sa9");
  });

  it("passes no project for the other policies", async () => {
    accounts.createServiceAccount.mockResolvedValue({ id: "sa9", userId: "u9" });
    await listAction(args(post({ intent: "create", name: "Kiosk", policy: "member_read", responsibleUserId: "u2" })));
    expect(accounts.createServiceAccount).toHaveBeenCalledWith(expect.objectContaining({ projectId: null, description: "" }));
  });

  it("rejects an unknown policy or intent before creating anything", async () => {
    const policy = (await listAction(args(post({ intent: "create", name: "x", policy: "root" })))) as { init: { status: number } };
    expect(policy.init.status).toBe(400);
    const intent = (await listAction(args(post({ intent: "delete" })))) as { init: { status: number } };
    expect(intent.init.status).toBe(400);
    expect(accounts.createServiceAccount).not.toHaveBeenCalled();
  });

  it("shows a validation failure with its status", async () => {
    accounts.createServiceAccount.mockRejectedValue(new BadRequestError("The responsible person must be a current member."));
    const res = (await listAction(args(post({ intent: "create", name: "x", policy: "member_read", responsibleUserId: "gone" })))) as {
      data: { error: string };
      init: { status: number };
    };
    expect(res.init.status).toBe(400);
    expect(res.data.error).toBe("The responsible person must be a current member.");
  });
});

describe("service account page", () => {
  const detailArgs = (request: Request) => args(request, { id: "sa1" });

  it("is admin only", async () => {
    vi.mocked(isAdmin).mockResolvedValue(false);
    expect(((await detailLoader(detailArgs(get()))) as Response).headers.get("Location")).toBe("/");
    const res = (await detailAction(detailArgs(post({ intent: "disable" })))) as { init: { status: number } };
    expect(res.init.status).toBe(403);
    expect(accounts.updateServiceAccount).not.toHaveBeenCalled();
    expect(intents.runDeveloperIntent).not.toHaveBeenCalled();
  });

  it("is a 404 for an account that doesn't exist", async () => {
    await expect(detailLoader(args(get(), { id: "missing" }))).rejects.toMatchObject({ status: 404 });
  });

  it("loads the account's own keys and webhooks, and hides webhooks for a public site account", async () => {
    dev.loadDeveloperPanel.mockResolvedValue({ keys: [] });
    const member = (await detailLoader(detailArgs(get()))) as { canReceiveEvents: boolean };
    expect(dev.loadDeveloperPanel).toHaveBeenCalledWith({ kind: "serviceAccount", serviceAccountId: "sa1" }, "admin-1");
    expect(member.canReceiveEvents).toBe(true);
    panel.loadServiceAccountRows.mockResolvedValue([{ ...row, policy: "public_site" }]);
    expect(((await detailLoader(detailArgs(get()))) as { canReceiveEvents: boolean }).canReceiveEvents).toBe(false);
  });

  it("edits the account", async () => {
    const res = await detailAction(
      detailArgs(post({ intent: "update", name: "Kiosk 2", description: "TV", policy: "project", projectId: "p1", responsibleUserId: "u3" })),
    );
    expect(res).toEqual({ saved: true });
    expect(accounts.updateServiceAccount).toHaveBeenCalledWith(
      expect.objectContaining({ id: "sa1", actorUserId: "admin-1", name: "Kiosk 2", policy: "project", projectId: "p1", responsibleUserId: "u3" }),
    );
  });

  it.each([
    ["enable", true],
    ["disable", false],
  ])("%s turns the account on or off and nothing else", async (intent, enabled) => {
    expect(await detailAction(detailArgs(post({ intent })))).toEqual({ saved: true });
    expect(accounts.updateServiceAccount).toHaveBeenCalledWith({ id: "sa1", actorUserId: "admin-1", enabled, request: expect.any(Request) });
  });

  it("won't edit an account that isn't there", async () => {
    panel.loadServiceAccountRows.mockResolvedValue([]);
    intents.errorResponse.mockReturnValue({ error: "mapped" });
    expect(await detailAction(detailArgs(post({ intent: "disable" })))).toEqual({ error: "mapped" });
    expect(intents.errorResponse).toHaveBeenCalledWith(expect.any(NotFoundError));
    expect(accounts.updateServiceAccount).not.toHaveBeenCalled();
  });

  it("runs key and webhook intents against this account", async () => {
    intents.runDeveloperIntent.mockResolvedValue({ revoked: true });
    expect(await detailAction(detailArgs(post({ intent: "revoke-key", keyId: "k1" })))).toEqual({ revoked: true });
    expect(intents.runDeveloperIntent).toHaveBeenCalledWith(
      expect.objectContaining({ owner: { kind: "serviceAccount", serviceAccountId: "sa1" }, actorUserId: "admin-1" }),
    );
  });
});
