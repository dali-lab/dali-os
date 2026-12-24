// @vitest-environment jsdom
import { describe, expect, it, vi } from "vitest";
import { renderDom, click } from "~/test-utils/render";
import type { FinalizeStatus } from "../../lib/staffing-board";
import { ProjectFinalizeRow } from "../StaffingColumnHeader";

const open: FinalizeStatus = { label: "Not finalized", dot: "neutral", blocked: null, due: true, finalized: false };
const byLabel = (label: string) => document.body.querySelector<HTMLButtonElement>(`button[aria-label="${label}"]`);

describe("ProjectFinalizeRow", () => {
  it("shows the state beside a Finalize button", () => {
    const onFinalize = vi.fn();
    const { container } = renderDom(<ProjectFinalizeRow projectName="Atlas" status={open} onFinalize={onFinalize} />);
    expect(container.textContent).toBe("Not finalizedFinalize");
    click(byLabel("Finalize Atlas")!);
    expect(onFinalize).toHaveBeenCalledTimes(1);
  });

  it("says why a blocked project can't be finalized", () => {
    const { container } = renderDom(
      <ProjectFinalizeRow
        projectName="Atlas"
        status={{ ...open, label: "1 possible hire", blocked: "Accept or remove Ada Lovelace to finalize" }}
        onFinalize={vi.fn()}
      />,
    );
    expect(byLabel("Finalize Atlas")!.disabled).toBe(true);
    expect(container.textContent).toContain("Accept or remove Ada Lovelace to finalize");
  });

  it("moves finalizing again into the menu once finalized", () => {
    const onFinalize = vi.fn();
    renderDom(
      <ProjectFinalizeRow
        projectName="Atlas"
        status={{ ...open, label: "Finalized", dot: "success", finalized: true }}
        onFinalize={onFinalize}
      />,
    );
    expect(byLabel("Finalize Atlas")).toBeNull();
    click(byLabel("Actions for Atlas")!);
    click(document.body.querySelector("[role='menuitem']")!);
    expect(onFinalize).toHaveBeenCalledTimes(1);
  });

  it("shows only the state to viewers who can't finalize", () => {
    const { container } = renderDom(<ProjectFinalizeRow projectName="Atlas" status={open} />);
    expect(container.textContent).toBe("Not finalized");
    expect(container.querySelector("button")).toBeNull();
  });
});
