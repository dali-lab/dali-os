import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { OCCURRENCE_KEYED, rekeyOccurrences } from "~/calendar/lib/occurrence-keys.server";
import type { EventTx } from "~/lib/events/emit.server";

const schema = readFileSync(resolve(__dirname, "../../../../prisma/schema.prisma"), "utf8");

function modelsKeyedByOccurrence() {
  const found: { model: string; column: string }[] = [];
  for (const block of schema.matchAll(/^model (\w+) \{([\s\S]*?)^\}/gm)) {
    const [, model, body] = block;
    const fields = body!.split("\n").map((l) => l.trim().split(/\s+/));
    const pointsAtMeeting = fields.some(([name, type]) => (name === "scheduledMeetingId" || name === "meetingNoteId") && type?.startsWith("String"));
    if (!pointsAtMeeting) continue;
    for (const [name, type] of fields) {
      if (type?.startsWith("DateTime") && /(occurrenceStart|originalStart)$/i.test(name!)) {
        found.push({ model: model!, column: name! });
      }
    }
  }
  return found;
}

describe("the occurrence key registry", () => {
  it("lists every column in schema.prisma that holds an occurrence's original start", () => {
    const registered = OCCURRENCE_KEYED.map((r) => `${r.model}.${r.keyColumn}`).sort();
    const inSchema = modelsKeyedByOccurrence().map((r) => `${r.model}.${r.column}`).sort();
    expect(registered).toEqual(inSchema);
  });

  it("points each entry at a real meeting column on that model", () => {
    for (const { model, meetingColumn } of OCCURRENCE_KEYED) {
      const body = schema.match(new RegExp(`^model ${model} \\{([\\s\\S]*?)^\\}`, "m"))![1]!;
      expect(body).toMatch(new RegExp(`^\\s*${meetingColumn}\\s`, "m"));
    }
  });
});

describe("rekeyOccurrences", () => {
  const exec = vi.fn(async () => 0);
  const tx = { $executeRawUnsafe: exec } as unknown as EventTx;

  beforeEach(() => exec.mockClear());

  it("shifts every registered table in two hops that land on the requested total", async () => {
    await rekeyOccurrences("m1", { kind: "shift", ms: 3_600_000 }, tx);

    expect(exec).toHaveBeenCalledTimes(OCCURRENCE_KEYED.length * 2);
    const hops = [...new Set(exec.mock.calls.map((c) => (c as unknown as [string, string])[1]))];
    const parkMs = 100 * 365 * 24 * 3_600_000;
    expect(hops).toEqual([`${parkMs} milliseconds`, `${3_600_000 - parkMs} milliseconds`]);
    for (const { model } of OCCURRENCE_KEYED) {
      expect(exec.mock.calls.some((c) => (c as unknown as [string])[0].includes(`UPDATE "${model}"`))).toBe(true);
    }
  });

  it("leaves keys before the bound alone, in both hops", async () => {
    const from = new Date("2026-10-13T14:00:00.000Z");
    await rekeyOccurrences("m1", { kind: "shift", ms: 3_600_000, from }, tx);

    const parkMs = 100 * 365 * 24 * 3_600_000;
    const floors = exec.mock.calls.map((c) => (c as unknown as [string, string, string, string | null])[3]);
    expect(new Set(floors)).toEqual(new Set([from.toISOString(), new Date(from.getTime() + parkMs).toISOString()]));
    for (const c of exec.mock.calls) {
      expect((c as unknown as [string])[0]).toMatch(/"\w+" >= \$3::timestamp\)$/);
    }
  });

  it("passes no floor for an unbounded shift", async () => {
    await rekeyOccurrences("m1", { kind: "shift", ms: 3_600_000 }, tx);
    expect(exec.mock.calls.every((c) => (c as unknown as [string, string, string, null])[3] === null)).toBe(true);
  });

  it("does nothing for a zero shift", async () => {
    await rekeyOccurrences("m1", { kind: "shift", ms: 0 }, tx);
    expect(exec).not.toHaveBeenCalled();
  });

  it("moves rows at and after the cut to the other meeting, shifting them with the new series", async () => {
    const cut = new Date("2026-09-24T14:00:00.000Z");
    await rekeyOccurrences("m1", { kind: "move", toMeetingId: "m2", fromKey: cut, shiftMs: 7_200_000 }, tx);

    expect(exec).toHaveBeenCalledTimes(OCCURRENCE_KEYED.length);
    const [sql, to, interval, from, at] = exec.mock.calls.find((c) => (c as unknown as [string])[0].includes('UPDATE "Page"')) as unknown as string[];
    expect(sql).toContain('"meetingNoteId" = $1');
    expect(sql).toContain('"meetingOccurrenceStart" >= $4::timestamp');
    expect([to, interval, from, at]).toEqual(["m2", "7200000 milliseconds", "m1", cut.toISOString()]);
  });

  it("snaps one key to another on every registered table, for that meeting only", async () => {
    const from = new Date("2026-10-02T19:00:00.000Z");
    const to = new Date("2026-10-01T19:00:00.000Z");
    await rekeyOccurrences("m1", { kind: "snap", from, to }, tx);

    expect(exec).toHaveBeenCalledTimes(OCCURRENCE_KEYED.length);
    const [sql, newKey, meeting, oldKey] = exec.mock.calls.find((c) => (c as unknown as [string])[0].includes('UPDATE "TimeEntry"')) as unknown as string[];
    expect(sql).toContain('"occurrenceStart" = $3::timestamp');
    expect(sql).not.toContain(">=");
    expect([newKey, meeting, oldKey]).toEqual([to.toISOString(), "m1", from.toISOString()]);
  });
});
