import { describe, expect, it } from "vitest";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { Checkbox } from "~/components/ui/Checkbox";

const html = (props: Parameters<typeof Checkbox>[0]) => renderToStaticMarkup(createElement(Checkbox, props));

describe("Checkbox indeterminate", () => {
  it("renders a minus and aria-checked mixed", () => {
    const out = html({ indeterminate: true, shape: "square", tone: "os", "aria-label": "all" });
    expect(out).toContain('aria-checked="mixed"');
    expect(out).toContain("data-indeterminate-mark");
    expect(out).toContain("lucide-minus");
    expect(out).not.toContain("lucide-check");
    expect(out).toContain("rounded-[4px]");
    expect(out).toContain("peer-indeterminate:bg-os-accent");
  });

  it("takes precedence over checked visually", () => {
    const out = html({ indeterminate: true, checked: true, onChange: () => {}, tone: "os" });
    expect(out).toContain("lucide-minus");
    expect(out).not.toContain("lucide-check");
  });

  it("renders as before when not indeterminate", () => {
    const out = html({ tone: "os" });
    expect(out).toContain("lucide-check");
    expect(out).not.toContain("lucide-minus");
    expect(out).not.toContain("aria-checked");
    expect(out).not.toContain("data-indeterminate-mark");
  });
});
