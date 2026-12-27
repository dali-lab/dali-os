import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it, vi } from "vitest";

const submitEmailAction = vi.hoisted(() => vi.fn(async () => Response.json({ ok: true })));
vi.mock("~/email/lib/email.server", () => ({ submitEmailAction }));

import * as route from "~/email/routes/api.email.draft";

describe("/api/email/draft", () => {
  it("runs the email action and has no page, so the answer is JSON", async () => {
    const request = new Request("http://x/api/email/draft", { method: "POST" });
    const res = (await route.action({ request } as never)) as Response;
    expect(submitEmailAction).toHaveBeenCalledWith(request);
    expect(await res.json()).toEqual({ ok: true });
    expect(Object.keys(route)).toEqual(["action"]);
  });

  it("is registered", () => {
    const routes = readFileSync(join(import.meta.dirname, "..", "..", "..", "routes.ts"), "utf8");
    expect(routes.includes('route("api/email/draft", "email/routes/api.email.draft.ts")')).toBe(true);
  });
});
