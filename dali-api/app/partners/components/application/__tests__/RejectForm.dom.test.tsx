// @vitest-environment jsdom
import { describe, expect, it, vi } from "vitest";
import { getButton, renderDom } from "~/test-utils/render";
import { RejectForm } from "../RejectForm";

describe("RejectForm", () => {
  it("labels its fields and buttons as every other form does", () => {
    const onCancel = vi.fn();
    const { container } = renderDom(<RejectForm applicationId="a1" onDone={() => {}} onCancel={onCancel} />);
    expect(container.textContent).not.toContain("*");
    expect(container.textContent).toContain("NoteOptional");
    expect(container.textContent).toContain("The partner sees this.");
    getButton(container, "Cancel").click();
    expect(onCancel).toHaveBeenCalledOnce();
  });
});
