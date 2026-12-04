import { describe, expect, it } from "vitest";
import { bulkDeleteOutcome, vaultAddOutcome } from "../console-messages";

const noun = { one: "branch", many: "branches" };
const ok = (done: number, failed: { name: string; reason: string }[] = []) => ({ ok: true, reply: { ok: true, done, failed } });

describe("bulkDeleteOutcome", () => {
  it("reports a clean run as a success", () => {
    const out = bulkDeleteOutcome(noun, "Deserto", [{ names: ["a", "b"], result: ok(2) }, { names: ["c"], result: ok(1) }]);
    expect(out).toEqual({ message: "Deleted 3 Deserto branches", variant: "success" });
  });

  it("uses the singular and skips the scope when there is none", () => {
    expect(bulkDeleteOutcome({ one: "Fly app", many: "Fly apps" }, null, [{ names: ["a"], result: ok(1) }]).message).toBe("Deleted 1 Fly app");
  });

  it("reports a partial run with the names that failed and one shared reason", () => {
    const reason = "Neon didn't delete it because its compute is running.";
    const out = bulkDeleteOutcome(noun, "Deserto", [{ names: ["a", "b", "c"], result: ok(1, [{ name: "b", reason }, { name: "c", reason }]) }]);
    expect(out.variant).toBe("error");
    expect(out.message).toBe(`1 of 3 Deserto branches deleted. 2 couldn't be deleted: b, c. ${reason}`);
  });

  it("pairs each name with its reason when they differ", () => {
    const out = bulkDeleteOutcome(noun, null, [
      { names: ["a", "b"], result: ok(0, [{ name: "a", reason: "It no longer exists." }, { name: "b", reason: "The provider is busy. Try again in a moment." }]) },
    ]);
    expect(out.message).toBe("0 of 2 branches deleted. 2 couldn't be deleted: a (It no longer exists), b (The provider is busy. Try again in a moment)");
  });

  it("counts every item in a chunk that never got an answer as failed", () => {
    const out = bulkDeleteOutcome(noun, null, [
      { names: ["a", "b"], result: { ok: false, reply: { error: "Something went wrong. Try again." } } },
      { names: ["c"], result: ok(1) },
    ]);
    expect(out.message).toBe("1 of 3 branches deleted. 2 couldn't be deleted: a, b. Something went wrong. Try again.");
  });

  it("shortens a long list of names", () => {
    const failed = ["a", "b", "c", "d", "e"].map((name) => ({ name, reason: "No." }));
    expect(bulkDeleteOutcome(noun, null, [{ names: failed.map((f) => f.name), result: ok(0, failed) }]).message).toContain("a, b, c and 2 more");
  });
});

describe("vaultAddOutcome", () => {
  it("totals the people added", () => {
    expect(vaultAddOutcome([{ ok: true, reply: { added: 2 } }, { ok: true, reply: { added: 1 } }], ["A", "B"])).toEqual({
      message: "Added 3 people to their groups",
      variant: "success",
    });
    expect(vaultAddOutcome([{ ok: true, reply: { added: 1 } }], ["A"]).message).toBe("Added 1 person to their group");
  });

  it("names the projects whose group wasn't updated", () => {
    const out = vaultAddOutcome([{ ok: true, reply: { added: 2 } }, { ok: false, reply: { error: "x" } }], ["Trails", "Deserto"]);
    expect(out.variant).toBe("error");
    expect(out.message).toBe("Added 2 people. The Deserto group wasn't updated.");
  });
});
