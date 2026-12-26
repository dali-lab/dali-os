import { expect, it } from "vitest";
import { appElements } from "./lib/elements";

// Loaded in the browser only, so there is no server markup to match.
const BROWSER_ONLY = /^(?:app\/)?components\/slides\/collab\//;

it("every server-rendered DndContext has its own id, or its rows fail hydration", () => {
  const missing = [...appElements()]
    .filter(([file]) => !BROWSER_ONLY.test(file))
    .flatMap(([file, els]) => els.filter((e) => e.name === "DndContext" && e.attr("id") === undefined).map((e) => `${file}:${e.line}`));
  expect(missing).toEqual([]);
});
