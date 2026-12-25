import { expect, it } from "vitest";
import { lineAt } from "../problem-ranges";

it("counts lines from 1", () => {
  expect([lineAt("a\nb", 0), lineAt("a\nb", 2)]).toEqual([1, 2]);
});
