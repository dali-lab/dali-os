// @vitest-environment jsdom
import { act } from "react";
import { beforeEach, expect, it, vi } from "vitest";
import { click, renderDom, typeInto } from "~/test-utils/render";
import { Combobox, MultiSelectList, Select } from "../floating";

beforeEach(() => vi.stubGlobal("ResizeObserver", class { observe() {} unobserve() {} disconnect() {} }));
const settle = () => act(async () => void (await new Promise((r) => setTimeout(r, 30))));
const enter = (el: Element, isComposing: boolean) =>
  act(() => void el.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", isComposing, bubbles: true, cancelable: true })));
const people = [{ value: "a", label: "Ada" }, { value: "c", label: "Cy" }];

async function check(field: HTMLInputElement, picked: () => void) {
  typeInto(field, "Cy");
  await settle();
  act(() => void field.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowDown", bubbles: true, cancelable: true })));
  await settle();
  enter(field, true);
  await settle();
  expect(picked).not.toHaveBeenCalled();
  enter(field, false);
  await settle();
  expect(picked).toHaveBeenCalledWith("c");
}

it("Combobox leaves Enter to the input method", async () => {
  const onChange = vi.fn();
  const { container } = renderDom(<Combobox value={null as never} options={people} onChange={onChange} ariaLabel="Who" />);
  const field = container.querySelector("input")!;
  act(() => field.focus());
  await check(field, onChange);
});

it("a searchable Select leaves Enter to the input method", async () => {
  const onChange = vi.fn();
  const { container } = renderDom(<Select value="a" options={people} searchable onChange={onChange} ariaLabel="Who" />);
  click(container.querySelector("button")!);
  await settle();
  await check(document.querySelector<HTMLInputElement>("[data-floating-ui-portal] input")!, onChange);
});

it("MultiSelect leaves Enter to the input method", async () => {
  const onToggle = vi.fn();
  const { container } = renderDom(<MultiSelectList values={[]} options={people} onToggle={onToggle} ariaLabel="Who" searchPlaceholder="Search" />);
  await check(container.querySelector<HTMLInputElement>("input")!, onToggle);
});
