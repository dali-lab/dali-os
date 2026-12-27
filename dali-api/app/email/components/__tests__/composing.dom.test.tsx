// @vitest-environment jsdom
import { act, useState } from "react";
import { createMemoryRouter, RouterProvider } from "react-router";
import { describe, expect, it, vi } from "vitest";
import { DialogProvider } from "~/components/ui/dialog";
import { click, getButton, renderDom, typeInto } from "~/test-utils/render";
import { AddressInput } from "../AddressInput";
import { InboxCategoriesSection } from "../InboxCategoriesSection";

const enter = (el: Element, isComposing: boolean) =>
  act(async () => void el.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true, isComposing })));

describe("the Enter that accepts a Japanese word", () => {
  it("doesn't pick a suggested address", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => Response.json({ contacts: [] })));
    function Field() {
      const [value, setValue] = useState("");
      return <AddressInput ariaLabel="To" value={value} onChange={setValue} known={[{ name: "Hanako", address: "hanako@x.edu" }]} domains={[]} />;
    }
    renderDom(<Field />);
    const input = document.querySelector("input")!;
    act(() => input.focus());
    typeInto(input, "hana");
    await enter(input, true);
    expect(input.value).toBe("hana");
    await enter(input, false);
    expect(input.value).toContain("hanako@x.edu");
    vi.unstubAllGlobals();
  });

  it("doesn't add an inbox to a category", async () => {
    const element = (
      <DialogProvider>
        <InboxCategoriesSection data={{ categories: [], members: [], groups: [] } as never} canEdit />
      </DialogProvider>
    );
    renderDom(<RouterProvider router={createMemoryRouter([{ path: "/", element }])} />);
    click(getButton(document, "New category"));
    const input = document.querySelector<HTMLInputElement>("[aria-label='Add an inbox address']")!;
    typeInto(input, "partners@dali.dartmouth.edu");
    await enter(input, true);
    expect(input.value).toBe("partners@dali.dartmouth.edu");
    await enter(input, false);
    expect(input.value).toBe("");
  });
});
