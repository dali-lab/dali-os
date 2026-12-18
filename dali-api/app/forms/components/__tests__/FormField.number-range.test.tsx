import { describe, it, expect } from "vitest";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { FormField, FormFieldList } from "../FormField";
import type { Question } from "~/types";

const noop = () => {};

function numberQ(data: Record<string, unknown>): Question {
  return { key: "n", type: "number", required: false, data: { label: "Hours", ...data } } as unknown as Question;
}

function inputTag(html: string) {
  return html.match(/<input[^>]*>/)?.[0] ?? "";
}

describe("number question range on the respondent form", () => {
  it("puts min and max on the input", () => {
    const html = renderToStaticMarkup(
      createElement(FormField, { question: numberQ({ min: 0, max: 20 }), value: "", onChange: noop }),
    );
    const tag = inputTag(html);
    expect(tag).toMatch(/\stype="number"/);
    expect(tag).toMatch(/\smin="0"/);
    expect(tag).toMatch(/\smax="20"/);
  });

  it("shows the allowed range when both bounds are set", () => {
    const html = renderToStaticMarkup(
      createElement(FormField, { question: numberQ({ min: 0, max: 20 }), value: "", onChange: noop }),
    );
    expect(html).toContain("Between 0 and 20");
  });

  it("shows a minimum-only hint", () => {
    const html = renderToStaticMarkup(
      createElement(FormField, { question: numberQ({ min: 5 }), value: "", onChange: noop }),
    );
    expect(html).toContain("At least 5");
    expect(inputTag(html)).toMatch(/\smin="5"/);
    expect(inputTag(html)).not.toMatch(/\smax=/);
  });

  it("shows a maximum-only hint", () => {
    const html = renderToStaticMarkup(
      createElement(FormField, { question: numberQ({ max: 10 }), value: "", onChange: noop }),
    );
    expect(html).toContain("At most 10");
    expect(inputTag(html)).toMatch(/\smax="10"/);
  });

  it("keeps a bound of zero", () => {
    const html = renderToStaticMarkup(
      createElement(FormField, { question: numberQ({ min: 0 }), value: "", onChange: noop }),
    );
    expect(html).toContain("At least 0");
    expect(inputTag(html)).toMatch(/\smin="0"/);
  });

  it("shows no range hint or bounds when none are set", () => {
    const html = renderToStaticMarkup(
      createElement(FormField, { question: numberQ({}), value: "", onChange: noop }),
    );
    expect(html).not.toMatch(/Between|At least|At most/);
    expect(inputTag(html)).not.toMatch(/\smin=|\smax=/);
  });

  it("applies in the list used by the public, member and preview forms", () => {
    const html = renderToStaticMarkup(
      createElement(FormFieldList, { questions: [numberQ({ min: 1, max: 3 })] }),
    );
    expect(html).toContain("Between 1 and 3");
    expect(inputTag(html)).toMatch(/\smin="1"/);
  });

  it("separates a huge bound with commas in the hint", () => {
    const html = renderToStaticMarkup(
      createElement(FormField, { question: numberQ({ min: 0, max: 1000000000 }), value: "", onChange: noop }),
    );
    expect(html).toContain("Between 0 and 1,000,000,000");
    expect(inputTag(html)).toMatch(/\smax="1000000000"/);
  });

  it("keeps negative and decimal bounds readable", () => {
    const html = renderToStaticMarkup(
      createElement(FormField, { question: numberQ({ min: -5, max: 2.5 }), value: "", onChange: noop }),
    );
    expect(html).toContain("Between -5 and 2.5");
  });

  it("shows no hint and no bounds when min is above max", () => {
    const html = renderToStaticMarkup(
      createElement(FormField, { question: numberQ({ min: 10, max: 5 }), value: "", onChange: noop }),
    );
    expect(html).not.toContain("Between");
    expect(inputTag(html)).not.toMatch(/\smin=/);
    expect(inputTag(html)).not.toMatch(/\smax=/);
  });
});
