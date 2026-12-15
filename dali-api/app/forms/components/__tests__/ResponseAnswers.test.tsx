// @vitest-environment jsdom
import { afterEach, describe, expect, it } from "vitest";
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

import { ResponseAnswers, type DrawerField } from "../ResponseAnswers";

let container: HTMLDivElement;
let root: Root | undefined;
afterEach(() => {
  if (root) act(() => root!.unmount());
  container?.remove();
  root = undefined;
});

async function render(fields: DrawerField[]) {
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
  await act(async () => root!.render(createElement(ResponseAnswers, { fields })));
}

describe("ResponseAnswers", () => {
  it("lists every field with a dash for blanks and notes beside labels", async () => {
    await render([
      { key: "a", label: "Coming back?", value: "Yes" },
      { key: "b", label: "Notes", value: "", note: "Not in the table" },
    ]);
    expect([...container.querySelectorAll("dt")].map((d) => d.textContent)).toEqual([
      "Coming back?",
      "NotesNot in the table",
    ]);
    expect([...container.querySelectorAll("dd")].map((d) => d.textContent)).toEqual(["Yes", "—"]);
  });

  it("links uploaded files", async () => {
    await render([{ key: "f", label: "Resume", value: "cv.pdf", files: [{ name: "cv.pdf", key: "uploads/cv.pdf" }] }]);
    expect(container.querySelector("a")?.getAttribute("href")).toBe("/api/upload/raw?key=uploads%2Fcv.pdf");
  });
});
