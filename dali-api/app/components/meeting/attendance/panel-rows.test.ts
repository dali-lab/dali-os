import { describe, expect, it } from "vitest";
import { countedRows, presenceRows } from "./panel-rows";
import type { PanelRow } from "./types";

const row = (userId: string, status: PanelRow["status"]) => ({ userId, name: userId, photoUrl: null, status }) as PanelRow;

describe("panel rows for the strip and the top-bar count", () => {
  const rows = [row("here", "Here"), row("absent", "Absent"), row("excused", "Excused"), row("none", null), row("opt", null), row("optHere", "Here")];

  it("maps status to present", () => {
    expect(presenceRows(rows).map((r) => [r.userId, r.present])).toEqual([
      ["here", true],
      ["absent", false],
      ["excused", false],
      ["none", false],
      ["opt", false],
      ["optHere", true],
    ]);
  });

  it("counts everyone but Excused and optional people who didn't come", () => {
    expect(countedRows(rows, ["opt", "optHere"]).map((r) => r.userId)).toEqual(["here", "absent", "none", "optHere"]);
  });
});
