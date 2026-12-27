// @vitest-environment jsdom
import { act, useRef } from "react";
import { createRoutesStub, Form, useLoaderData, useSubmit } from "react-router";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { click, getButton, renderDom, typeInto } from "~/test-utils/render";
import { EditableSection } from "../EditableSection";

let name: string;
const action = vi.fn();
const settle = (ms = 30) => act(async () => void (await new Promise((r) => setTimeout(r, ms))));
const field = () => document.querySelector<HTMLInputElement>("input[name=name]");
const section = (title: string) => [...document.querySelectorAll("section")].find((s) => s.querySelector("h2")!.textContent === title)!;

function Inside({ title = "Details" }: { title?: string }) {
  const { name } = useLoaderData() as { name: string };
  const submit = useSubmit();
  const formRef = useRef<HTMLFormElement>(null);
  return (
    <EditableSection title={title} canEdit onSave={() => (formRef.current ? submit(formRef.current) : undefined)}>
      {({ editing }) =>
        editing ? <Form method="post" ref={formRef}><input name="name" required defaultValue={name} /></Form> : <p>{name}</p>
      }
    </EditableSection>
  );
}

function Around() {
  const { name } = useLoaderData() as { name: string };
  const submit = useSubmit();
  const formRef = useRef<HTMLFormElement>(null);
  return (
    <Form method="post" ref={formRef}>
      <EditableSection title="Details" canEdit onSave={() => (formRef.current ? submit(formRef.current) : undefined)}>
        {({ editing }) => (editing ? <input name="name" required defaultValue={name} /> : <p>{name}</p>)}
      </EditableSection>
    </Form>
  );
}

async function open(Component: () => React.ReactNode) {
  const Stub = createRoutesStub([
    { path: "/", Component, HydrateFallback: () => null, loader: () => ({ name }), action: async ({ request }) => action(Object.fromEntries(await request.formData())) },
  ]);
  renderDom(<Stub />);
  await settle();
  click(getButton(section("Details"), "Edit"));
}

beforeEach(() => {
  name = "Ada";
  action.mockReset();
});

describe.each([["inside the section", () => <Inside />], ["around the section", Around]])("EditableSection with its form %s", (_where, Page) => {
  it("keeps what was typed when the save is refused, then closes on the one that works", async () => {
    action.mockResolvedValueOnce({ error: "That name is taken." });
    await open(Page);
    typeInto(field()!, "Bo");
    click(getButton(document, "Save"));
    await settle();
    expect(field()?.value).toBe("Bo");
    action.mockImplementationOnce(async (data: { name: string }) => {
      name = data.name;
      return { ok: true };
    });
    click(getButton(document, "Save"));
    await settle();
    expect(field()).toBeNull();
    expect(section("Details").textContent).toContain("Bo");
  });

  it("stays open and busy while the save runs", async () => {
    let answer = (_: unknown) => {};
    action.mockReturnValueOnce(new Promise((resolve) => (answer = resolve)));
    await open(Page);
    click(getButton(document, "Save"));
    await settle();
    expect(field()).not.toBeNull();
    expect(getButton(document, "Cancel").disabled).toBe(true);
    await act(async () => answer({ ok: true }));
    await settle();
    expect(field()).toBeNull();
  });

  it("sends nothing while a required field is empty", async () => {
    await open(Page);
    typeInto(field()!, "");
    click(getButton(document, "Save"));
    await settle();
    expect(action).not.toHaveBeenCalled();
    expect(field()).not.toBeNull();
  });
});

it("a save cut off by another section's save stays open", async () => {
  action.mockReturnValueOnce(new Promise(() => {})).mockResolvedValueOnce({ ok: true });
  await open(() => (<><Inside /><Inside title="Status" /></>));
  click(getButton(section("Status"), "Edit"));
  click(getButton(section("Details"), "Save"));
  await settle();
  click(getButton(section("Status"), "Save"));
  await settle(60);
  expect(section("Details").querySelector("input")).not.toBeNull();
  expect(section("Status").querySelector("input")).toBeNull();
});
