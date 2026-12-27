import { beforeEach, describe, expect, it, vi } from "vitest";

const { isCore, rescindBinding } = vi.hoisted(() => ({ isCore: vi.fn(), rescindBinding: vi.fn() }));
vi.mock("~/lib/db.server", () => ({ prisma: {} }));
vi.mock("~/lib/roles", () => ({ isCore }));
vi.mock("~/signing/lib/activate.server", () => ({ activateVersion: vi.fn(), publishVersion: vi.fn() }));
vi.mock("~/signing/lib/document.server", () => ({}));
vi.mock("~/signing/lib/rescind.server", () => ({ rescindBinding }));
vi.mock("~/drive/lib/drive-receivers.server", () => ({ resolveFilingFolder: vi.fn(), singletonSlot: vi.fn() }));
vi.mock("../../../registry", async () => {
  class McpNotFoundError extends Error {}
  class McpForbiddenError extends Error {}
  class McpInvalidError extends Error {}
  return { McpNotFoundError, McpForbiddenError, McpInvalidError, requireForAction: vi.fn() };
});

import { runManageAgreement } from "../manage-agreement";
import { McpForbiddenError, McpInvalidError, McpNotFoundError } from "../../../registry";

const ctx = { user: { id: "u1" }, request: new Request("http://x") } as never;
const args = { action: "rescind", documentId: "d1", bindingId: "b1", note: "Typo" };

beforeEach(() => {
  vi.clearAllMocks();
  isCore.mockResolvedValue(true);
});

describe("manage_agreement rescind", () => {
  it("rescinds as the caller and reports how many people were told", async () => {
    rescindBinding.mockResolvedValue({ ok: true, notified: 3 });
    expect(await runManageAgreement(ctx, args)).toEqual({ ok: true, notified: 3 });
    expect(rescindBinding).toHaveBeenCalledWith(
      expect.objectContaining({ documentId: "d1", bindingId: "b1", note: "Typo", userId: "u1" }),
    );
  });

  it("is Core only", async () => {
    isCore.mockResolvedValue(false);
    await expect(runManageAgreement(ctx, args)).rejects.toBeInstanceOf(McpForbiddenError);
    expect(rescindBinding).not.toHaveBeenCalled();
  });

  it("separates a missing agreement from a refusal", async () => {
    rescindBinding.mockResolvedValueOnce({ error: "Agreement not found." });
    await expect(runManageAgreement(ctx, args)).rejects.toBeInstanceOf(McpNotFoundError);
    rescindBinding.mockResolvedValueOnce({ error: "This agreement was already rescinded." });
    await expect(runManageAgreement(ctx, args)).rejects.toBeInstanceOf(McpInvalidError);
  });
});
