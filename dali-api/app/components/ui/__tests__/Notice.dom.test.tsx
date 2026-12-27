// @vitest-environment jsdom
import { describe, expect, it, vi } from "vitest";
import { click, renderDom } from "~/test-utils/render";
import { Notice } from "~/components/ui/Notice";

const mount = (el: React.ReactElement) => renderDom(el).container.firstElementChild as HTMLElement;

describe("Notice", () => {
  it("is a white card whose icon carries the tone, never a colored wash", () => {
    for (const tone of ["info", "warning", "danger", "success"] as const) {
      const el = mount(<Notice tone={tone}>Check this</Notice>);
      expect(el.className).toContain("bg-card");
      expect(el.className).not.toMatch(/bg-(os-|destructive)/);
      expect(el.querySelector("svg")).not.toBeNull();
    }
  });

  it("interrupts only for a problem", () => {
    expect(mount(<Notice tone="danger">No</Notice>).getAttribute("role")).toBe("alert");
    expect(mount(<Notice>Fine</Notice>).getAttribute("role")).toBe("status");
  });

  it("shows its action, and a close button only when it can close", () => {
    const onClose = vi.fn();
    const el = mount(<Notice onClose={onClose} action={<button type="button">Show them</button>}>Two people</Notice>);
    expect(el.textContent).toContain("Show them");
    click(el.querySelector('[aria-label="Dismiss"]')!);
    expect(onClose).toHaveBeenCalledOnce();
    expect(mount(<Notice>Stays</Notice>).querySelector("button")).toBeNull();
  });

  it("drops its action to its own row on a phone, after the close button", () => {
    const el = mount(<Notice onClose={() => {}} action={<button type="button">Download</button>}>Get the app</Notice>);
    expect(el.className).toContain("max-sm:flex-wrap");
    const action = [...el.querySelectorAll("button")].find((b) => b.textContent === "Download")!.parentElement!;
    expect(action.className).toMatch(/max-sm:order-last.*max-sm:basis-full/);
  });
});
