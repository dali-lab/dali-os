import { describe, expect, it, vi } from "vitest";

const handle = vi.hoisted(() => vi.fn());
vi.mock("~/projects/lib/term-forms-actions.server", () => ({ handleTermFormsAction: handle }));

import { action } from "../api.core.term-forms";

describe("POST /api/core/term-forms", () => {
  it("is the shared term forms action, which checks Core and the flag itself", async () => {
    handle.mockResolvedValue(Response.json({ error: "Forbidden" }, { status: 403 }));
    const request = new Request("http://os.test/api/core/term-forms", { method: "POST" });
    const res = await action({ request } as never);
    expect(handle).toHaveBeenCalledWith(request);
    expect(res.status).toBe(403);
  });
});
