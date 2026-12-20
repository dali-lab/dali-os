// @vitest-environment jsdom
import { describe, expect, it, vi } from "vitest";
import { click, renderDom } from "~/test-utils/render";
import { LedgerCard, LedgerRowStatus, summaryPill } from "~/projects/components/ChartStringLedger";
import { missingTerms, upcomingTermIds } from "~/projects/components/ChartStringPanel";
import type { GrantRow, LedgerCheck, PtaeoSummary } from "~/lib/chart-string-ledger";

const grant = (over: Partial<GrantRow> = {}): GrantRow => ({
  pta: "523069.5000.B04626",
  projectName: "Sample Grant",
  projectStatus: "ACTIVE",
  awardNumber: "B04626",
  awardStatus: "ACTIVE",
  awardEnd: "2099-03-31T04:00:00Z",
  org: "330",
  orgName: "ArtSci DALI Lab",
  sponsor: "Example Sponsor LLC",
  ...over,
});

const ptaeo = (over: Partial<PtaeoSummary> = {}): PtaeoSummary => ({
  kind: "PTAEO",
  found: true,
  grant: grant(),
  payrollOk: true,
  payrollSays: null,
  suggestion: null,
  ...over,
});

const terms = [
  { id: "t27s", code: "27S" },
  { id: "t27w", code: "27W" },
  { id: "t26f", code: "26F" },
  { id: "t26s", code: "26S" },
];

describe("missingTerms", () => {
  it("the current and next term matter now", () => {
    expect(upcomingTermIds(terms, "t26f")).toEqual(["t26f", "t27w"]);
    expect(upcomingTermIds(terms, "t27s")).toEqual(["t27s"]);
    expect(upcomingTermIds(terms, null)).toEqual([]);
  });

  it("flags an upcoming term with no string when an earlier term had one", () => {
    const rows = [{ termId: "t26f", termCode: "26F", isCurrent: true, type: "PTAEO" as const }];
    expect(missingTerms(rows, terms, "t26f")).toEqual([{ termId: "t27w", termCode: "27W", lastCode: "26F" }]);
  });

  it("names the latest earlier term, and ignores superseded rows, GL rows and projects that never had a string", () => {
    expect(
      missingTerms(
        [
          { termId: "t26s", termCode: "26S", isCurrent: true, type: "PTAEO" as const },
          { termId: "t26f", termCode: "26F", isCurrent: false, type: "PTAEO" as const },
        ],
        terms,
        "t26f",
      ),
    ).toEqual([
      { termId: "t26f", termCode: "26F", lastCode: "26S" },
      { termId: "t27w", termCode: "27W", lastCode: "26S" },
    ]);
    expect(missingTerms([], terms, "t26f")).toEqual([]);
    expect(missingTerms([{ termId: "t26s", termCode: "26S", isCurrent: true, type: "GL" }], terms, "t26f")).toEqual([]);
  });
});

describe("summaryPill", () => {
  it("uses one word per state", () => {
    expect(summaryPill({ kind: "GL", legal: true, description: null, dartmouthSays: null, reason: null, suggestion: null })).toEqual({
      tone: "success",
      label: "Valid",
    });
    expect(summaryPill({ kind: "GL", legal: false, description: null, dartmouthSays: null, reason: null, suggestion: null }).label).toBe(
      "Turned off",
    );
    expect(summaryPill(ptaeo({ found: false, grant: null })).label).toBe("Not in Dartmouth yet");
    expect(summaryPill(ptaeo({ grant: grant({ awardStatus: "AT_RISK" }) }))).toEqual({ tone: "warning", label: "At risk" });
  });
});

describe("LedgerCard", () => {
  it("shows the grant, its sponsor and why payroll isn't accepted", () => {
    const check: LedgerCheck = {
      status: "warning",
      summary: ptaeo({ grant: grant({ awardEnd: "2020-11-30T05:00:00Z" }), payrollOk: false }),
      warnings: [],
    };
    const { container } = renderDom(<LedgerCard check={check} onUse={() => {}} />);
    const text = container.textContent ?? "";
    expect(text).toContain("Sample Grant");
    expect(text).toContain("Example Sponsor LLC");
    expect(text).toContain("Not accepted, the award has ended");
    expect(text).toContain("It can still be saved as typed");
    expect(text).not.toContain("—");
  });

  it("offers Dartmouth's lab line in place of a turned-off one", () => {
    const onUse = vi.fn();
    const check: LedgerCheck = {
      status: "warning",
      summary: {
        kind: "GL",
        legal: false,
        description: "Magnuson Center · DALI Lab · Projects",
        dartmouthSays: "This combination is disabled.",
        reason: "Old Magnuson Center line. DALI Lab charges entity 20, org 330 now.",
        suggestion: "20.330.161028.128512.4000",
      },
      warnings: [],
    };
    const { container } = renderDom(<LedgerCard check={check} onUse={onUse} />);
    expect(container.textContent).toContain("Turned off");
    expect(container.textContent).toContain("This combination is disabled.");
    click([...container.querySelectorAll("button")].find((b) => b.textContent === "Use this string")!);
    expect(onUse).toHaveBeenCalledWith("20.330.161028.128512.4000");
  });

  it("says plainly when Dartmouth didn't answer", () => {
    const { container } = renderDom(<LedgerCard check={{ status: "unavailable", summary: null, warnings: [] }} onUse={() => {}} />);
    expect(container.textContent).toContain("Dartmouth's ledger didn't answer");
  });

  it("explains a grant Dartmouth doesn't have yet", () => {
    const { container } = renderDom(
      <LedgerCard check={{ status: "not_found", summary: ptaeo({ found: false, grant: null }), warnings: [] }} onUse={() => {}} />,
    );
    expect(container.textContent).toContain("Not in Dartmouth yet");
    expect(container.textContent).toContain("New awards appear after OSP sets them up.");
  });
});

describe("LedgerRowStatus", () => {
  const view = (summary: PtaeoSummary, status: "ok" | "warning" = "ok") => ({ status, checkedAt: null, summary });

  it("shows a pill on current and next term rows", () => {
    const { container } = renderDom(
      <LedgerRowStatus ledger={view(ptaeo())} normalized="523069.5000.B04626.XXXXX.330" loud onUse={() => {}} />,
    );
    expect(container.textContent).toContain("Active");
    expect(container.textContent).toContain("Sample Grant · Example Sponsor LLC · Ends Mar 31, 2099");
  });

  it("keeps past terms quiet, with no pill", () => {
    const { container } = renderDom(
      <LedgerRowStatus ledger={view(ptaeo())} normalized="523069.5000.B04626.XXXXX.330" loud={false} onUse={() => {}} />,
    );
    expect(container.textContent).toBe("Sample Grant · Example Sponsor LLC · Ends Mar 31, 2099");
  });

  it("marks a damaged row Not valid and offers Dartmouth's string", () => {
    const onUse = vi.fn();
    const ledger = view(ptaeo({ grant: grant({ projectName: "Old Grant" }), suggestion: "522693.5000.B04560.XXXXX.722" }), "warning");
    const { container } = renderDom(
      <LedgerRowStatus ledger={ledger} normalized="5226935000.B04560.XXXXX.722" loud={false} onUse={onUse} />,
    );
    expect(container.textContent).toContain("Not valid");
    expect(container.textContent).toContain("Dartmouth has 522693.5000.B04560, Old Grant.");
    click(container.querySelector("button")!);
    expect(onUse).toHaveBeenCalledWith("522693.5000.B04560.XXXXX.722");
  });

  it("shows nothing for a row never checked", () => {
    const { container } = renderDom(
      <LedgerRowStatus ledger={{ status: null, checkedAt: null, summary: null }} normalized="20.330.161028.128512.4000" loud onUse={() => {}} />,
    );
    expect(container.textContent).toBe("");
  });
});
