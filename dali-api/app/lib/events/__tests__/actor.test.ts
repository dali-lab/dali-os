import { describe, expect, it } from "vitest";
import { actorUserId, memberActor, resolveActor, serviceActor, SYSTEM } from "../actor";

describe("actors", () => {
  it("builds member, service and system actors", () => {
    expect(memberActor("u1")).toEqual({ kind: "member", userId: "u1" });
    expect(serviceActor("s1")).toEqual({ kind: "service", userId: "s1" });
    expect(SYSTEM).toEqual({ kind: "system" });
  });

  it("treats an auth object as a member", () => {
    expect(resolveActor({ user: { id: "u9" } })).toEqual({ kind: "member", userId: "u9" });
  });

  it("passes explicit actors through", () => {
    expect(resolveActor(serviceActor("s1"))).toEqual({ kind: "service", userId: "s1" });
    expect(resolveActor(SYSTEM)).toBe(SYSTEM);
  });

  it("has no user id for the system", () => {
    expect(actorUserId(SYSTEM)).toBeNull();
    expect(actorUserId(memberActor("u1"))).toBe("u1");
    expect(actorUserId(serviceActor("s1"))).toBe("s1");
  });
});
