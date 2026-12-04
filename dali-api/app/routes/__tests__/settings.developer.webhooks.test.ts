import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("~/lib/db.server", () => ({ prisma: {} }));
const viewer = vi.hoisted(() => ({ requireLabViewer: vi.fn() }));
vi.mock("~/lib/lab-viewer.server", () => viewer);
const detail = vi.hoisted(() => ({ loadWebhookDetail: vi.fn(), runWebhookIntent: vi.fn(), webhookErrorResponse: vi.fn() }));
vi.mock("~/lib/webhook-detail.server", () => detail);

import { action, handle, loader } from "~/routes/settings.developer.webhooks.$id";
import { NotFoundError } from "~/lib/http-error";

const args = (request: Request) => ({ request, params: { id: "w1" }, context: {} }) as never;
const get = () => new Request("http://localhost/settings/developer/webhooks/w1");
const post = (fields: Record<string, string>) =>
  new Request("http://localhost/settings/developer/webhooks/w1", { method: "POST", body: new URLSearchParams(fields) });

beforeEach(() => {
  vi.clearAllMocks();
  viewer.requireLabViewer.mockResolvedValue({ userId: "u1" });
});

describe("webhook detail access", () => {
  it("lets members, alumni and admins in, and nobody else", async () => {
    detail.loadWebhookDetail.mockResolvedValue({});
    await loader(args(get()));
    const [, options] = viewer.requireLabViewer.mock.calls[0]!;
    expect(options.allow({ isLabMemberOrAlum: true, isAdmin: false })).toBe(true);
    expect(options.allow({ isLabMemberOrAlum: false, isAdmin: true })).toBe(true);
    expect(options.allow({ isLabMemberOrAlum: false, isAdmin: false })).toBe(false);
  });

  it("answers 404 when someone else's webhook is asked for", async () => {
    detail.loadWebhookDetail.mockRejectedValue(new NotFoundError("Webhook not found."));
    await expect(loader(args(get()))).rejects.toMatchObject({ status: 404 });
  });

  it("rethrows unexpected errors", async () => {
    detail.loadWebhookDetail.mockRejectedValue(new Error("db down"));
    await expect(loader(args(get()))).rejects.toThrow("db down");
  });
});

describe("webhook detail loader and action", () => {
  it("loads by id for the viewer", async () => {
    detail.loadWebhookDetail.mockResolvedValue({ webhook: { id: "w1" } });
    expect(await loader(args(get()))).toEqual({ webhook: { id: "w1" } });
    expect(detail.loadWebhookDetail).toHaveBeenCalledWith("w1", "u1");
  });

  it("runs the intent for the viewer on that webhook", async () => {
    detail.runWebhookIntent.mockResolvedValue({ tested: true });
    expect(await action(args(post({ intent: "test" })))).toEqual({ tested: true });
    const call = detail.runWebhookIntent.mock.calls[0]![0];
    expect(call).toMatchObject({ id: "w1", actorUserId: "u1" });
    expect(call.form.get("intent")).toBe("test");
  });

  it("maps errors", async () => {
    const boom = new Error("x");
    detail.runWebhookIntent.mockRejectedValue(boom);
    detail.webhookErrorResponse.mockReturnValue({ error: "mapped" });
    expect(await action(args(post({ intent: "test" })))).toEqual({ error: "mapped" });
    expect(detail.webhookErrorResponse).toHaveBeenCalledWith(boom);
  });
});

describe("webhook detail breadcrumbs", () => {
  it("leads back to Settings for a personal webhook", () => {
    expect(handle.breadcrumbTrail({ webhook: { name: "Board to Slack" }, ownedByServiceAccount: false })).toEqual([
      { label: "Settings", to: "/settings" },
      { label: "API keys & webhooks", to: "/settings/developer" },
      { label: "Board to Slack" },
    ]);
  });

  it("leads back to Service accounts for an account's webhook", () => {
    expect(handle.breadcrumbTrail({ webhook: { name: "Kiosk hook" }, ownedByServiceAccount: true }).at(-2)).toEqual({
      label: "Service accounts",
      to: "/admin/accounts/service-accounts",
    });
  });
});
