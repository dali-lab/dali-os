// @vitest-environment jsdom
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { FinalizeAction, StaffingPlanPill, StaffingPlanSubtitle } from "../StaffingPlanCard";
import type { StaffingPlan } from "~/projects/lib/staffing-plan";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let root: Root;
let container: HTMLDivElement;

const plan: StaffingPlan = {
  spots: [
    { domainId: "ios", name: "iOS", slots: 2 },
    { domainId: "pm", name: "PM", slots: 1 },
  ],
  total: 3,
  pi: "Ada Lovelace",
  funding: { type: "DALI_PTAEO", feeCents: 800_000 },
  note: "Hardware heavy",
};

async function mount(p: StaffingPlan | undefined, onParentDown = vi.fn()) {
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
  await act(async () => {
    root.render(
      createElement(
        "div",
        { onPointerDown: onParentDown, onMouseDown: onParentDown },
        createElement(StaffingPlanPill, {
          assignedCount: 1,
          assignedByDomain: new Map([["ios", 1]]),
          plan: p,
        }),
      ),
    );
  });
  return onParentDown;
}

afterEach(() => {
  act(() => root.unmount());
  container.remove();
  document.body.innerHTML = "";
});

const trigger = () => [...container.querySelectorAll("button")].find((b) => /assigned|Planning/.test(b.textContent ?? ""));

describe("StaffingPlanPill", () => {
  it("shows only the assigned count when Planning has nothing for the project", async () => {
    await mount(undefined);
    expect(container.textContent).toBe("1 assigned");
    expect(trigger()).toBeUndefined();
  });

  it("shows the plan on focus: spots against assignments, team size, PI, funding and note", async () => {
    await mount(plan);
    expect(trigger()!.textContent).toBe("1 of 3 assigned");
    await act(async () => trigger()!.focus());
    const text = document.body.textContent ?? "";
    expect(text).toContain("Planned for this term");
    expect(text).toContain("iOS1 of 2");
    expect(text).toContain("PM0 of 1");
    expect(text).toContain("Team size3");
    expect(text).toContain("PIAda Lovelace");
    expect(text).toContain("FundingDALI PTAEO · $8,000");
    expect(text).toContain("Hardware heavy");
  });

  it("renders the overlay on an opaque card background and a pill without underline", async () => {
    await mount(plan);
    expect(trigger()!.className).toMatch(/rounded-full/);
    expect(trigger()!.className).not.toMatch(/border/);
    expect(trigger()!.className).not.toMatch(/underline/);
    await act(async () => trigger()!.focus());
    const tip = document.querySelector('[role="tooltip"]') as HTMLElement;
    expect(tip.querySelector(".bg-os-card") ?? tip.closest(".bg-os-card") ?? (tip.className.includes("bg-os-card") ? tip : null)).not.toBeNull();
    expect(trigger()!.getAttribute("aria-describedby")).toBe(tip.id);
  });

  it("turns amber when assigned exceeds planned", async () => {
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
    await act(async () => {
      root.render(createElement(StaffingPlanPill, { assignedCount: 5, assignedByDomain: new Map(), plan }));
    });
    expect(trigger()!.className).toMatch(/bg-os-amber\/25/);
  });

  it("keeps a long note and a long spot name inside the overlay", async () => {
    await mount({ ...plan, note: "Partner wants a weekly demo. ".repeat(40), spots: [{ domainId: "x", name: "Product design and user experience research", slots: 1 }], total: 1 });
    await act(async () => trigger()!.focus());
    const tip = document.querySelector('[role="tooltip"]') as HTMLElement;
    expect(tip.querySelector("p")!.className).toMatch(/max-h-40.*overflow-y-auto/);
    expect(tip.querySelector("li span")!.className).toMatch(/break-words/);
  });

  it("keeps a press on the trigger from starting a column drag", async () => {
    const parent = await mount(plan);
    await act(async () => {
      trigger()!.dispatchEvent(new MouseEvent("mousedown", { bubbles: true }));
      trigger()!.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true }));
    });
    expect(parent).not.toHaveBeenCalled();
  });

  it("keeps the possible hires count before the plan", async () => {
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
    await act(async () => {
      root.render(
        createElement(
          "div",
          null,
          createElement(StaffingPlanPill, { assignedCount: 2, assignedByDomain: new Map(), plan }),
          createElement(StaffingPlanSubtitle, { possibleHires: 1 }),
        ),
      );
    });
    expect(container.textContent).toBe("2 of 3 assigned1 possible hire");
  });

  it("stacks the possible hires count above the full-width action", async () => {
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
    await act(async () => {
      root.render(createElement(StaffingPlanSubtitle, { possibleHires: 2, action: createElement("button", null, "Go") }));
    });
    expect(container.firstElementChild!.className).toMatch(/flex-col/);
    expect(container.textContent).toBe("2 possible hiresGo");
  });

  it("labels a plan with no spots and leaves out what wasn't set", async () => {
    await mount({ spots: [], total: 0, pi: null, funding: null, note: "Waiting on the partner" });
    expect(trigger()!.textContent).toBe("1 assigned");
    await act(async () => trigger()!.focus());
    const text = document.body.textContent ?? "";
    expect(text).toContain("No spots planned.");
    expect(text).not.toContain("Funding");
    expect(text).not.toContain("PI");
  });
});

async function renderFinalize(state: "none" | "unfinalized" | "drifted" | "finalized") {
  await act(async () => {
    root.render(
      createElement(FinalizeAction, { projectName: "Alpha", state, pending: 1, canManage: true, tooltip: "t", onFinalize: () => {} }),
    );
  });
}
const celebrating = () => container.querySelector(".os-finalize-pop");

describe("FinalizeAction celebration", () => {
  const mountEmpty = () => {
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
  };

  it("plays when the project moves from unfinalized to finalized", async () => {
    mountEmpty();
    await renderFinalize("unfinalized");
    expect(celebrating()).toBeNull();
    await renderFinalize("finalized");
    expect(celebrating()).not.toBeNull();
    expect(container.querySelector(".os-finalize-ring")).not.toBeNull();
    expect(container.querySelector(".os-finalize-label")!.textContent).toBe("Finalized");
    expect(container.querySelector("button")!.getAttribute("aria-label")).toBe("Finalize Alpha");
  });

  it("waits for the finalize modal to close before celebrating", async () => {
    mountEmpty();
    const render = (state: "unfinalized" | "finalized", hold: boolean) =>
      act(async () => {
        root.render(
          createElement(FinalizeAction, { projectName: "Alpha", state, pending: 1, canManage: true, tooltip: "t", onFinalize: () => {}, hold }),
        );
      });
    await render("unfinalized", true);
    await render("finalized", true);
    expect(celebrating()).toBeNull();
    await render("finalized", false);
    expect(celebrating()).not.toBeNull();
  });

  it("does not play on the first render of an already finalized project", async () => {
    mountEmpty();
    await renderFinalize("finalized");
    expect(celebrating()).toBeNull();
    expect(container.querySelector(".os-finalize-ring")).toBeNull();
    expect(container.querySelector("button")!.textContent).toBe("Finalized");
  });

  it("finalized reads as done: green backing, text only, still clickable", async () => {
    mountEmpty();
    await renderFinalize("finalized");
    const btn = container.querySelector("button")!;
    expect(btn.className).toMatch(/bg-os-success-fill/);
    expect(btn.className).toMatch(/text-os-success-ink/);
    expect(btn.className).not.toMatch(/opacity-/);
    expect(btn.className).not.toMatch(/disabled|cursor-not-allowed/);
    expect(btn.className).toMatch(/font-semibold/);
    expect(btn.hasAttribute("aria-disabled")).toBe(false);
    expect(btn.querySelector("svg")).toBeNull();
  });

  it("finalized is compact and right-aligned with no highlight line, ring or border", async () => {
    mountEmpty();
    await renderFinalize("finalized");
    const cls = container.querySelector("button")!.className;
    expect(cls).toMatch(/\bself-end\b/);
    expect(cls).not.toMatch(/\bw-full\b/);
    expect(cls).not.toMatch(/shadow|ring-1|ring-inset|border/);
    await renderFinalize("unfinalized");
    expect(container.querySelector("button")!.className).toMatch(/\bw-full\b/);
    expect(container.querySelector("button")!.className).not.toMatch(/self-end/);
  });

  it("unfinalized is text only, and drifted says Finalize again with the amber count", async () => {
    mountEmpty();
    await renderFinalize("unfinalized");
    expect(container.querySelector("button")!.textContent).toBe("Finalize");
    expect(container.querySelector("svg")).toBeNull();
    await renderFinalize("drifted");
    expect(container.querySelector("button")!.textContent).toBe("Finalize again1");
    expect(container.querySelector(".bg-os-amber\\/25")).not.toBeNull();
  });

  it("uses small text and sits clear of a wrapped title", async () => {
    mountEmpty();
    await renderFinalize("unfinalized");
    const cls = container.querySelector("button")!.className;
    expect(cls).toMatch(/\btext-xs\b/);
    expect(cls).not.toMatch(/\btext-sm\b/);
    act(() => {
      root.render(createElement(StaffingPlanSubtitle, { action: createElement("span") }));
    });
    expect(container.firstElementChild!.className).toMatch(/\bpt-3\b/);
  });

  it("stops after it has played", async () => {
    vi.useFakeTimers();
    try {
      mountEmpty();
      await renderFinalize("unfinalized");
      await renderFinalize("finalized");
      expect(celebrating()).not.toBeNull();
      await act(async () => {
        vi.advanceTimersByTime(1000);
      });
      expect(celebrating()).toBeNull();
    } finally {
      vi.useRealTimers();
    }
  });

  it("does not play for drifted, and the animation is off under reduced motion", async () => {
    mountEmpty();
    await renderFinalize("unfinalized");
    await renderFinalize("drifted");
    expect(celebrating()).toBeNull();
    const css = readFileSync(join(process.cwd(), "app/app.css"), "utf8");
    const reduced = css.slice(css.indexOf("@media (prefers-reduced-motion: reduce) {\n  .os-enter-rise"));
    expect(reduced.slice(0, 400)).toMatch(/\.os-finalize-pop[\s\S]*\.os-finalize-ring[\s\S]*animation: none/);
  });
});

describe("staffing band contrast", () => {
  const css = readFileSync(join(process.cwd(), "app/app.css"), "utf8");
  const LIGHT = css.indexOf("html.light .os-shell,\n.light {");
  const hex = (name: string, theme: "dark" | "light") => {
    const re = new RegExp(`--(?:color-)?${name}:\\s*(#[0-9a-fA-F]{6})`);
    const m = css.slice(theme === "dark" ? 0 : LIGHT).match(re) ?? css.match(re);
    if (!m) throw new Error(name);
    return m[1];
  };
  const rgb = (h: string) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
  const lum = (c: number[]) => {
    const [r, g, b] = c.map((v) => ((v /= 255) <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
    return 0.2126 * r + 0.7152 * g + 0.0722 * b;
  };
  const ratio = (a: number[], b: number[]) => {
    const [hi, lo] = [lum(a), lum(b)].sort((x, y) => y - x);
    return (hi + 0.05) / (lo + 0.05);
  };
  it.each(["light", "dark"] as const)("on-band text, meta text and amber pill meet AA in %s", (theme) => {
    const band = rgb(hex("os-band", theme));
    const white = rgb(hex("os-on-band", theme));
    const meta = white.map((v, i) => v * 0.78 + band[i] * 0.22);
    expect(ratio(white, band)).toBeGreaterThanOrEqual(4.5);
    expect(ratio(meta, band)).toBeGreaterThanOrEqual(4.5);
    expect(ratio(rgb(hex("os-incomplete-ink", theme)), rgb(hex("os-incomplete-fill", theme)))).toBeGreaterThanOrEqual(4.5);
    expect(ratio(rgb(hex("os-incomplete-fill", theme)), band)).toBeGreaterThanOrEqual(3);
  });

  it.each(["light", "dark"] as const)("the gray chip and the amber chip keep readable text in %s", (theme) => {
    const band = rgb(hex("os-band", theme));
    const white = rgb(hex("os-on-band", theme));
    const amber = rgb(hex("os-amber", theme));
    const mix = (top: number[], under: number[], a: number) => top.map((v, i) => v * a + under[i] * (1 - a));
    const chip = mix(white, band, 0.1);
    const meta = mix(white, chip, 0.78);
    expect(ratio(meta, chip)).toBeGreaterThanOrEqual(4.5);
    const amberChip = mix(amber, band, 0.25);
    expect(ratio(white, amberChip)).toBeGreaterThanOrEqual(4.5);
    const button = mix(white, band, 0.15);
    expect(ratio(white, button)).toBeGreaterThanOrEqual(4.5);
    const mixMatch = new RegExp(`--color-os-success-fill:\\s*color-mix\\(in srgb, var\\(--color-os-green\\) (\\d+)%, var\\(--color-os-band\\)\\)`, "g");
    const fills = [...css.matchAll(mixMatch)];
    expect(fills).toHaveLength(2);
    const pct = Number(fills[theme === "dark" ? 0 : 1][1]) / 100;
    const fill = mix(rgb(hex("os-green", theme)), band, pct);
    const ink = theme === "dark" ? rgb(hex("os-success-ink", theme)) : white;
    expect(ratio(ink, fill)).toBeGreaterThanOrEqual(4.5);
  });
});
