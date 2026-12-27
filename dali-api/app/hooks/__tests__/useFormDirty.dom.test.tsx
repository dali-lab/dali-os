// @vitest-environment jsdom
import { act, Activity, useState } from "react";
import { beforeEach, expect, it, vi } from "vitest";
import { renderDom, typeInto } from "~/test-utils/render";
import { Checkbox } from "~/components/ui/Checkbox";
import { FormField } from "~/components/ui/FormField";
import { Select } from "~/components/ui/floating";
import { useFormDirty } from "../useFormDirty";

beforeEach(() => vi.stubGlobal("ResizeObserver", class { observe() {} unobserve() {} disconnect() {} }));
const settle = () => act(async () => void (await new Promise((r) => setTimeout(r, 20))));

let form: ReturnType<typeof useFormDirty>;
let show: (visible: boolean) => void;

function Fields() {
  form = useFormDirty({ saving: false, error: null });
  return (
    <form key={form.formKey} ref={form.formRef}>
      <FormField label="Seats" name="seats" optional defaultValue="20" hint="A waitlist opens when these are full." />
      <Checkbox name="reviewed" label="An instructor reviews each application" description="People apply first." />
      <Select
        name="template"
        ariaLabel="Template"
        defaultValue="lab"
        options={[{ value: "lab", label: "Lab default" }, { value: "ui", label: "UI course" }]}
      />
    </form>
  );
}

function Page() {
  const [visible, setVisible] = useState(true);
  show = (next) => act(() => setVisible(next));
  return (
    <Activity mode={visible ? "visible" : "hidden"}>
      <Fields />
    </Activity>
  );
}

const field = (name: string) => document.querySelector<HTMLInputElement>(`[name=${name}]`)!;

it("still knows about an edit once its hidden page shows again, and discards to the first value", async () => {
  renderDom(<Page />);
  typeInto(field("seats"), "25");
  await settle();
  expect(form.dirty).toBe(true);
  show(false);
  show(true);
  await settle();
  expect(form.dirty).toBe(true);
  expect(field("seats").value).toBe("25");
  act(() => form.discard());
  await settle();
  expect(form.dirty).toBe(false);
  expect(field("seats").value).toBe("20");
});

it("names a changed field without its hint or Optional", async () => {
  renderDom(<Page />);
  typeInto(field("seats"), "25");
  await settle();
  expect(form.changed).toEqual(["Seats"]);
  typeInto(field("seats"), "20");
  act(() => field("reviewed").click());
  await settle();
  expect(form.changed).toEqual(["An instructor reviews each application"]);
});

it("notices an option picked by typing its first letter on the closed select", async () => {
  renderDom(<Page />);
  const trigger = document.querySelector<HTMLElement>("button[aria-haspopup=listbox]")!;
  act(() => trigger.focus());
  act(() => void trigger.dispatchEvent(new KeyboardEvent("keydown", { key: "u", bubbles: true, cancelable: true })));
  await settle();
  expect(document.querySelector<HTMLSelectElement>("select")!.value).toBe("ui");
  expect(form.dirty).toBe(true);
});
