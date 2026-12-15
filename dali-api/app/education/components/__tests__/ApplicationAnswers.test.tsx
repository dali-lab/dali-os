import { describe, it, expect } from "vitest";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { ApplicationAnswers } from "../ApplicationAnswers";
import type { FormAnswerRow } from "~/forms/lib/answer-rows.server";

const html = (rows: FormAnswerRow[]) => renderToStaticMarkup(createElement(ApplicationAnswers, { rows }));

describe("ApplicationAnswers", () => {
  it("shows the shared dash for a blank answer", () => {
    const out = html([{ key: "d", label: "Dietary details", value: "" }]);
    expect(out).toContain("Dietary details");
    expect(out).toContain("—");
    expect(out).not.toContain("No answer");
  });

  it("links each uploaded file by name through the upload route", () => {
    const out = html([
      {
        key: "f",
        label: "Resume",
        value: "cv.pdf, cover.pdf",
        files: [
          { name: "cv.pdf", key: "uploads/a/cv.pdf" },
          { name: "cover.pdf", key: "uploads/a/cover.pdf" },
        ],
      },
    ]);
    expect(out.match(/<a /g)).toHaveLength(2);
    expect(out).toContain("/api/upload/raw?key=uploads%2Fa%2Fcv.pdf");
    expect(out).not.toContain("uploads/a/cv.pdf</");
  });

  it("says so when the form has no questions", () => {
    expect(html([])).toContain("No questions on this form.");
  });
});
