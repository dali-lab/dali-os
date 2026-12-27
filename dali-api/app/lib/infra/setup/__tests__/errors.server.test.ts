import { describe, expect, it, vi } from "vitest";

vi.mock("~/lib/db.server", () => ({ prisma: {} }));

vi.mock("~/lib/env.server", () => ({ getEnv: () => ({}) }));

import { FlyApiError } from "~/lib/infra/fly.server";
import { NeonApiError, NeonOperationError } from "~/lib/infra/neon.server";
import { ProtectedResourceError } from "~/lib/infra/guard.server";
import { GENERIC_STEP_ERROR, SetupStepError, githubPermissionMessage, plainSetupError } from "../errors.server";

const gh = (status: number, message: string) => Object.assign(new Error(message), { status });

describe("plainSetupError", () => {
  it("maps a taken Fly name to a plain sentence without the raw body", () => {
    const msg = plainSetupError(new FlyApiError(422, 'Fly API 422 on /apps: {"error":"name_taken"}'), { appName: "trail-map" });
    expect(msg).toBe("Another Fly app already uses the name trail-map, so setup needs a different name.");
    expect(msg).not.toContain("422");
  });

  it.each([401, 403])("maps Fly %s to a rejected token", (status) => {
    expect(plainSetupError(new FlyApiError(status, "raw"), { orgSlug: "trail" })).toBe(
      "Fly didn't accept the org token for trail. A new token can be pasted on the infrastructure page.",
    );
  });

  it("maps capacity and address failures", () => {
    expect(plainSetupError(new FlyApiError(412, "insufficient resources to create new machine"))).toContain("room for the machine");
    expect(plainSetupError(new FlyApiError(422, "could not allocate ip_assignments shared_v4"))).toContain("give the app an address");
  });

  it("maps provider outages and rate limits", () => {
    expect(plainSetupError(new FlyApiError(503, "x"))).toContain("problem on its side");
    expect(plainSetupError(new FlyApiError(429, "x"))).toContain("limiting requests");
    expect(plainSetupError(new NeonApiError(429, "x"))).toContain("limiting requests");
    expect(plainSetupError(new NeonApiError(500, "x"))).toContain("problem on its side");
  });

  it("maps Neon failures", () => {
    expect(plainSetupError(new NeonOperationError("Neon couldn't finish create_branch: boom"))).toBe("Neon couldn't finish the change.");
    expect(plainSetupError(new NeonApiError(401, "x"))).toContain("didn't accept the DALI OS key");
    expect(plainSetupError(new NeonApiError(423, "quota exceeded"))).toContain("reached its limit");
  });

  it("keeps step errors and protected-resource messages as written", () => {
    expect(plainSetupError(new SetupStepError("Plain."))).toBe("Plain.");
    expect(plainSetupError(new ProtectedResourceError("dali-api-prod"))).toContain("protected platform resource");
  });

  it("maps GitHub name conflicts, missing things and rate limits", () => {
    expect(plainSetupError(gh(422, "Repository creation failed: name already exists on this account"))).toContain("already exists");
    expect(plainSetupError(gh(404, "Not Found"))).toContain("couldn't find");
    expect(plainSetupError(gh(403, "API rate limit exceeded"))).toContain("limiting requests");
  });

  it("falls back to a generic message and never leaks the raw text", () => {
    const msg = plainSetupError(new Error("ECONNRESET secret-ish detail"));
    expect(msg).toBe(GENERIC_STEP_ERROR);
  });

  it("names the missing GitHub permission", () => {
    expect(githubPermissionMessage("Secrets (write)")).toContain("missing the Secrets (write) permission");
  });

  it("contains no em dashes", () => {
    const all = [
      GENERIC_STEP_ERROR,
      githubPermissionMessage("x"),
      plainSetupError(new FlyApiError(422, "name_taken")),
      plainSetupError(new FlyApiError(401, "x")),
      plainSetupError(new NeonApiError(423, "x")),
    ].join(" ");
    expect(all).not.toContain(String.fromCharCode(0x2014));
  });
});
