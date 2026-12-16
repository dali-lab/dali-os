// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { createRoutesStub } from "react-router";
import { InlineFieldEditor } from "~/members/components/MemberProfileView";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const member = {
  firstName: "Mira",
  lastName: "Chen",
  hometown: null,
  netId: "f00abcd",
  dietaryRestrictions: "Vegetarian",
  birthday: null,
} as never;

let container: HTMLDivElement;
let root: Root;
afterEach(() => {
  act(() => root.unmount());
  container.remove();
});

async function mount(onDone = vi.fn(), result: { error: string } | null = null) {
  const posted: FormData[] = [];
  const Stub = createRoutesStub([
    {
      path: "/",
      action: async ({ request }) => {
        posted.push(await request.formData());
        return result;
      },
      Component: () => createElement(InlineFieldEditor, { member, field: "hometown", label: "Hometown", onDone }),
    },
  ]);
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
  await act(async () => root.render(createElement(Stub, { initialEntries: ["/"] })));
  return { posted, onDone };
}

describe("InlineFieldEditor", () => {
  it("saves just that field and keeps every other value as it was", async () => {
    const { posted, onDone } = await mount();
    const input = container.querySelector<HTMLInputElement>('input[name="hometown"]:not([type="hidden"])')!;
    expect(input).not.toBeNull();
    input.value = "Seattle";
    await act(async () => container.querySelector("form")!.requestSubmit());
    expect(posted).toHaveLength(1);
    expect(posted[0].getAll("hometown")).toEqual(["Seattle"]);
    expect(posted[0].get("intent")).toBe("profile");
    expect(posted[0].get("netId")).toBe("f00abcd");
    expect(posted[0].get("dietaryRestrictions")).toBe("Vegetarian");
    expect(onDone).toHaveBeenCalled();
  });

  it("keeps the field usable on a narrow card by wrapping Cancel and Save below it", async () => {
    await mount();
    const input = container.querySelector('input[name="hometown"]:not([type="hidden"])')!;
    expect(input.className).toContain("min-w-32");
    expect(container.querySelector("form")!.className).toContain("flex-wrap");
    const buttons = [...container.querySelectorAll("button")];
    expect(buttons.map((b) => b.textContent)).toEqual(["Cancel", "Save"]);
    expect(buttons[0].parentElement).toBe(buttons[1].parentElement);
    expect(buttons[0].parentElement).not.toBe(container.querySelector("form"));
  });

  it("stays open and shows the error when the save is rejected", async () => {
    const { posted, onDone } = await mount(vi.fn(), { error: "Birthday must be a valid date." });
    const input = container.querySelector<HTMLInputElement>('input[name="hometown"]:not([type="hidden"])')!;
    input.value = "Seattle";
    await act(async () => container.querySelector("form")!.requestSubmit());
    expect(posted).toHaveLength(1);
    expect(onDone).not.toHaveBeenCalled();
    expect(container.querySelector('[role="alert"]')?.textContent).toBe("Birthday must be a valid date.");
  });

  it("closes without saving on Cancel", async () => {
    const { posted, onDone } = await mount();
    const cancel = [...container.querySelectorAll("button")].find((b) => b.textContent === "Cancel")!;
    await act(async () => cancel.click());
    expect(onDone).toHaveBeenCalled();
    expect(posted).toHaveLength(0);
  });

  it("fits inside the row it opens in, so the rows below don't jump", async () => {
    await mount();
    const form = container.querySelector("form")!;
    expect(form.className).toContain("-my-2");
    expect(form.className).toContain("flex-1");
    const input = container.querySelector<HTMLInputElement>('input[name="hometown"]:not([type="hidden"])')!;
    expect(input.className).toContain("flex-1");
    expect(input.className).not.toContain("w-40");
  });
});
