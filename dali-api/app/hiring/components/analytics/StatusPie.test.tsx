import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { createElement } from "react";
import { renderToString } from "react-dom/server";

import { PIPELINE_STAGE_ORDER } from "~/hiring/lib/pipeline-stage";
import { StatusPie, legendWithCount, stageColor } from "./StatusPie";

describe("slice colors", () => {
  const src = readFileSync(join(import.meta.dirname, "StatusPie.tsx"), "utf8");

  it("come from the hiring status dots, with edges that follow the mode", () => {
    expect(src).toContain("--color-os-dot-");
    expect(src).not.toMatch(/#(fff|000)\b/);
  });

  it("is grey for applications nobody has submitted", () => {
    expect(stageColor("InProgress")).toBe("var(--color-os-dot-unset)");
  });

  it("are different for every stage", () => {
    expect(new Set(PIPELINE_STAGE_ORDER.map(stageColor)).size).toBe(PIPELINE_STAGE_ORDER.length);
  });

  it("stay off the legend's words, which use the text color", () => {
    expect(src).toContain('<span className="text-foreground">{phone ?');
  });
});

describe("legend on a phone", () => {
  it("carries the count the outside label would have shown", () => {
    const data = [{ status: "InReview", label: "In review", count: 6 }];
    expect(legendWithCount("In review", data)).toBe("In review: 6");
    expect(legendWithCount("Accepted", data)).toBe("Accepted: 0");
  });
});

describe("StatusPie SSR", () => {
  it("renders to a string under SSR without throwing (regression for #434)", () => {
    expect(() =>
      renderToString(
        createElement(StatusPie, {
          data: [
            { status: "Accepted", label: "Accepted", count: 3 },
            { status: "Rejected", label: "Rejected", count: 5 },
          ],
          selected: [],
          onPick: () => {},
        }),
      ),
    ).not.toThrow();
  });

  it("draws nothing when there are no applications", () => {
    const html = renderToString(
      createElement(StatusPie, {
        data: [{ status: "Accepted", label: "Accepted", count: 0 }],
        selected: [],
        onPick: () => {},
      }),
    );
    expect(html).toBe("");
  });
});
