import { describe, expect, it } from "vitest";
import { INFRA_ERROR, plainInfraError } from "../infra-errors";

const err = (name: string, status?: number, message = "") => Object.assign(new Error(message), { name, status });

describe("plainInfraError", () => {
  it.each([
    [err("FlyApiError", 401, "Fly API 401 on /apps: {token}"), INFRA_ERROR.flyToken],
    [err("FlyApiError", 403), INFRA_ERROR.flyToken],
    [err("FlyApiError", 422, 'Fly API 422 on /apps: {"status":"name_taken"}'), INFRA_ERROR.nameTaken],
    [err("FlyApiError", 422, "other validation"), INFRA_ERROR.generic],
    [err("FlyApiError", 429), INFRA_ERROR.busy],
    [err("FlyApiError", 503, "upstream"), INFRA_ERROR.busy],
    [err("FlyApiError", 500, "could not reserve resource for machine: insufficient resources"), INFRA_ERROR.capacity],
    [err("NeonApiError", 500), INFRA_ERROR.busy],
    [err("NeonApiError", 422, "cannot delete a branch that has child branches"), INFRA_ERROR.branchHasChildren],
    [err("NeonApiError", 409, "endpoint is running"), INFRA_ERROR.computeRunning],
    [err("NeonApiError", 423, "quota exceeded"), INFRA_ERROR.quotaReached],
    [err("NeonApiError", 403), INFRA_ERROR.neonRejected],
    [err("NeonApiError", 429), INFRA_ERROR.busy],
    [err("NeonOperationError", undefined, "Neon couldn't finish start_compute: boom"), INFRA_ERROR.neonFailed],
    [new Error("socket hang up"), INFRA_ERROR.generic],
    ["a string", INFRA_ERROR.generic],
    [null, INFRA_ERROR.generic],
  ])("maps %s", (e, text) => {
    expect(plainInfraError(e)).toBe(text);
  });

  it("keeps the authored message of a Vaultwarden error", () => {
    expect(plainInfraError(err("VaultwardenError", 400, "That person isn't in this project's group."))).toBe("That person isn't in this project's group.");
  });

  it("never lets a provider path or body through", () => {
    for (const e of [err("FlyApiError", 500, "Fly API 500 on /apps/x: {secret}"), err("NeonApiError", 500, "Neon API 500 on /projects")]) {
      expect(plainInfraError(e)).not.toMatch(/API|\/|\{/);
    }
  });
});
