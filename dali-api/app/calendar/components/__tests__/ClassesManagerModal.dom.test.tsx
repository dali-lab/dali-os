// @vitest-environment jsdom
import { describe, expect, it, vi } from "vitest";
import { act } from "react";
import { ClassesManagerModal } from "~/calendar/components/ClassesManager";
import type { LoaderData } from "~/calendar/lib/types";
import { mountPage } from "~/booking/components/__tests__/harness";

const data = {
  classTerm: { id: "t1", code: "26F" },
  classTerms: [{ id: "t1", code: "26F" }],
  classDestinations: [],
  memberClasses: [],
} as unknown as LoaderData;

describe("ClassesManagerModal", () => {
  it("is a titled dialog and closes on Escape and on the close button", async () => {
    const onClose = vi.fn();
    await mountPage(<ClassesManagerModal data={data} onClose={onClose} />);
    const dialog = document.body.querySelector("[role='dialog']")!;
    expect(dialog.getAttribute("aria-modal")).toBe("true");
    expect(dialog.textContent).toContain("Classes · 26F");
    await act(async () => {
      document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" }));
    });
    expect(onClose).toHaveBeenCalledTimes(1);
    await act(async () => {
      document.body.querySelector<HTMLElement>("button[aria-label='Close']")!.click();
    });
    expect(onClose).toHaveBeenCalledTimes(2);
  });
});
