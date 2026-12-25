// @vitest-environment jsdom
import { act } from "react";
import { Trash2 } from "lucide-react";
import { expect, it, vi } from "vitest";
import { renderDom } from "~/test-utils/render";
import { IconButton } from "../IconButton";

it("with a reason it can't be used, stays reachable, says why, and does nothing", async () => {
  const onClick = vi.fn();
  const onSubmit = vi.fn((e: { preventDefault: () => void }) => e.preventDefault());
  const { container } = renderDom(
    <form onSubmit={onSubmit}>
      <IconButton type="submit" label="Delete Design" icon={Trash2} onClick={onClick} disabledReason="In use, so it can't be deleted" />
    </form>,
  );
  const button = container.querySelector("button")!;
  expect(button.disabled).toBe(false);
  expect(button.getAttribute("aria-disabled")).toBe("true");
  expect(button.getAttribute("aria-label")).toBe("Delete Design");
  await act(async () => button.focus());
  expect(document.body.textContent).toContain("In use, so it can't be deleted");
  await act(async () => button.click());
  expect(onClick).not.toHaveBeenCalled();
  expect(onSubmit).not.toHaveBeenCalled();
});
