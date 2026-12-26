import { describe, it, expect } from "vitest";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { MemoryRouter } from "react-router";
import { ProjectPlanningTable } from "../ProjectPlanningTable";
import type { PlanningProjectModel, PlanningProjectRow } from "../../lib/planning-gap";

function row(over: Partial<PlanningProjectRow> = {}): PlanningProjectRow {
  return {
    key: "project:p1",
    kind: "project",
    refId: "p1",
    name: "Gallery kiosk",
    source: "renewing",
    state: "Continuing",
    spotsByDomain: { eng: 3, des: 1 },
    spots: 4,
    counted: true,
    domains: [
      { domainId: "eng", name: "Engineering", count: 3 },
      { domainId: "des", name: "Design", count: 1 },
    ],
    ...over,
  };
}

function render(model: Partial<PlanningProjectModel>) {
  return renderToStaticMarkup(
    createElement(
      MemoryRouter,
      null,
      createElement(ProjectPlanningTable, {
        termCode: "27W",
        model: { renewing: [], fresh: [], totals: { renewing: 0, fresh: 0, spots: 0 }, ...model },
        onRowClick: () => {},
      }),
    ),
  );
}

describe("ProjectPlanningTable", () => {
  it("shows the PI, or says there is none", () => {
    expect(render({ renewing: [row({ piName: "Ada Lovelace" })] })).toContain("Ada Lovelace");
    expect(render({ renewing: [row()] })).toContain("No PI");
  });

  it("shows a row's state, spots and domains", () => {
    const html = render({ renewing: [row()], totals: { renewing: 4, fresh: 0, spots: 4 } });
    expect(html).toContain("Gallery kiosk");
    expect(html).toContain("Continuing");
    expect(html).toContain("Engineering 3, Design 1");
    expect(html).toContain("4 (4 renewing, 0 new)");
  });

  it("says when a row has no spots set", () => {
    expect(render({ renewing: [row({ spots: 0, domains: [], spotsByDomain: {} })] })).toContain("No spots set");
  });

  it("labels each group with its count and skips an empty one", () => {
    const html = render({ fresh: [row({ key: "application:a", source: "new", state: "Interview" })] });
    expect(html).toContain("New");
    expect(html).toContain(">1</span>");
    expect(html).not.toContain("Renewing");
  });

  it("renders projects and applications as buttons that open a popup, not links away", () => {
    const html = render({
      renewing: [row()],
      fresh: [row({ key: "application:a", kind: "application", refId: "a", source: "new", state: "Deciding" })],
    });
    expect(html).not.toContain("href=");
    expect(html.match(/type="button"/g)).toHaveLength(2);
  });

  it("sets a row that isn't counted apart, and says what it would add", () => {
    const html = render({
      renewing: [row({ counted: false }), row({ key: "project:p2", name: "Kept" })],
      fresh: [row({ key: "a", source: "new", counted: false, spots: 3 })],
      totals: { renewing: 4, fresh: 0, spots: 4 },
    });
    expect(html).toContain('tabular-nums text-os-muted">+4</span>');
    expect(html).toContain('text-muted-foreground">Gallery kiosk');
    expect(html).toContain('font-semibold text-foreground">Kept');
    expect(html.match(/bg-os-well/g)).toHaveLength(2);
    expect(html).toContain("+7 more if the undecided ones go ahead");
  });

  it("says nothing about undecided rows when every row counts", () => {
    const html = render({ renewing: [row()] });
    expect(html).toContain('tabular-nums text-foreground">4</span>');
    expect(html).not.toContain("undecided");
    expect(html).not.toContain("bg-os-well");
  });

  it("shows the state as a tag with its dot", () => {
    expect(render({ renewing: [row({ state: "Undecided" })] })).toContain("bg-os-dot-waiting");
    expect(render({ renewing: [row()] })).toContain("bg-os-dot-done");
  });

  it("names the term when there is nothing to show", () => {
    expect(render({})).toContain("No projects or applications for 27W yet.");
  });
});
