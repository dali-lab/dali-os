import { describe, expect, it } from "vitest";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { MemoryRouter } from "react-router";
import { DetailsTab } from "../DetailsTab";

const html = (formAnswers: Parameters<typeof DetailsTab>[0]["formAnswers"]) =>
  renderToStaticMarkup(
    createElement(
      MemoryRouter,
      null,
      createElement(DetailsTab, {
        applicationId: "a1",
        summary: null,
        formAnswers,
        domains: [],
        canEdit: false,
        onChanged: () => {},
      }),
    ),
  );

describe("DetailsTab answers", () => {
  it("links each uploaded file and shows the shared blank for an empty answer", () => {
    const out = html([
      { key: "q", label: "Goals", value: "" },
      {
        key: "f",
        label: "Attachments",
        value: "brief.pdf, budget.pdf",
        files: [
          { name: "brief.pdf", key: "uploads/p/brief.pdf" },
          { name: "budget.pdf", key: "uploads/p/budget.pdf" },
        ],
      },
    ]);
    expect(out).toContain("—");
    expect(out.match(/<a /g)).toHaveLength(2);
    expect(out).toContain("/api/upload/raw?key=uploads%2Fp%2Fbrief.pdf");
  });
});
