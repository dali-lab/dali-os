import { beforeEach, describe, expect, it, vi } from "vitest";

const handler = vi.hoisted(() => vi.fn());
vi.mock("~/lib/betterauth.server", () => ({ auth: { handler } }));

import { action, loader } from "~/routes/api.auth.$";

const post = (path: string) =>
  action({ request: new Request(`http://localhost${path}`, { method: "POST", body: "{}" }) } as never) as Promise<Response>;
const get = (path: string) => loader({ request: new Request(`http://localhost${path}`) } as never) as Promise<Response>;

beforeEach(() => {
  vi.clearAllMocks();
  handler.mockImplementation(async () => new Response("ok"));
});

describe("/api/auth/*", () => {
  it.each([
    "/api/auth/admin/list-user-sessions",
    "/api/auth/admin/list-users",
    "/api/auth/admin/impersonate-user",
    "/api/auth/admin/stop-impersonating",
    "/api/auth/admin/update-user",
    "/api/auth/admin/remove-user",
    "/api/auth/admin/set-role",
    "/api/auth/admin",
    "/api/auth/admin/",
    "/api/auth/ADMIN/list-users",
    "/api/auth//admin/list-users",
    "/api/auth/x/../admin/list-users",
    "/api/auth/%61dmin/../admin/list-users",
  ])("never hands %s to the auth handler", async (path) => {
    for (const res of [await post(path), await get(path)]) {
      expect(res.status).toBe(404);
    }
    expect(handler).not.toHaveBeenCalled();
  });

  it.each(["/api/auth/get-session", "/api/auth/passkey/list-user-passkeys", "/api/auth/administrator"])(
    "forwards %s",
    async (path) => {
      expect(await (await get(path)).text()).toBe("ok");
      expect(await (await post(path)).text()).toBe("ok");
      expect(handler).toHaveBeenCalledTimes(2);
    },
  );
});
