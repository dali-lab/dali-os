import { describe, expect, it } from "vitest";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { FormField } from "~/components/ui/FormField";

describe("FormField input attributes", () => {
  it("passes maxLength, disabled and inputMode to a single-line input", () => {
    const html = renderToStaticMarkup(
      createElement(FormField, { label: "Link", value: "", onChange: () => {}, maxLength: 120, disabled: true, inputMode: "url" }),
    );
    expect(html).toContain('maxLength="120"');
    expect(html).toContain("disabled");
    expect(html).toContain('inputMode="url"');
  });

  it("passes maxLength to a multiline field", () => {
    const html = renderToStaticMarkup(
      createElement(FormField, { label: "Note", multiline: true, value: "", onChange: () => {}, maxLength: 400 }),
    );
    expect(html).toContain("<textarea");
    expect(html).toContain('maxLength="400"');
  });

  it("hides the label visually but keeps it in the markup", () => {
    const html = renderToStaticMarkup(createElement(FormField, { label: "Title", labelHidden: true, value: "", onChange: () => {} }));
    expect(html).toContain('<span class="sr-only">Title</span>');
  });
});

describe("FormField control types", () => {
  const html = (props: Record<string, unknown>) => renderToStaticMarkup(createElement(FormField, { label: "Amount", ...props }));

  it("renders number, password and tel types with min, max and step", () => {
    const out = html({ type: "number", min: 0, max: 10, step: 0.5, defaultValue: "1" });
    expect(out).toContain('type="number"');
    expect(out).toContain('min="0"');
    expect(out).toContain('max="10"');
    expect(out).toContain('step="0.5"');
    expect(html({ type: "password" })).toContain('type="password"');
    expect(html({ type: "tel" })).toContain('type="tel"');
  });

  it("passes id, readOnly, autoComplete, inputMode and name", () => {
    const out = html({ id: "amt", readOnly: true, autoComplete: "off", inputMode: "decimal", name: "amount" });
    expect(out).toContain('id="amt"');
    expect(out).toContain("readOnly");
    expect(out).toContain('autoComplete="off"');
    expect(out).toContain('inputMode="decimal"');
    expect(out).toContain('name="amount"');
  });

  it("sets aria-invalid with the destructive border", () => {
    const out = html({ invalid: true });
    expect(out).toContain('aria-invalid="true"');
    expect(out).toContain("border-destructive");
  });

  it("puts className on the label and keeps multiline resize and mono", () => {
    const out = html({ className: "col-span-2", multiline: true, mono: true });
    expect(out).toMatch(/<label class="[^"]*col-span-2/);
    expect(out).toContain("resize-y");
    expect(out).toContain("font-mono");
  });

  it("uses the shared field surface", () => {
    expect(html({})).toContain("bg-os-well");
  });
});
