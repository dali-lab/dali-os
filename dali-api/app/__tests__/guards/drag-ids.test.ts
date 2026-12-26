import { expect, it } from "vitest";
import { elementsOf } from "./lib/elements";
import { appFilesWithText, parseAppFile } from "./lib/source";

// Loaded in the browser only, so there is no server markup to match.
const BROWSER_ONLY = /^components\/slides\/collab\//;

const CONTEXTS = appFilesWithText(/\.tsx$/, BROWSER_ONLY)
  .filter(({ src }) => src.includes("<DndContext"))
  .flatMap(({ f }) => elementsOf(parseAppFile(f)).filter((e) => e.name === "DndContext").map((e) => ({ at: `${f}:${e.line}`, id: e.attr("id") })));

it("every server-rendered DndContext has its own id, or its rows fail hydration", () => {
  expect(CONTEXTS.length).toBeGreaterThan(5);
  expect(CONTEXTS.filter((c) => c.id === undefined).map((c) => c.at)).toEqual([]);
});
