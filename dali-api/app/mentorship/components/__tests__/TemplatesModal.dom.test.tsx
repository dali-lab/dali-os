// @vitest-environment jsdom
import { act } from "react";
import { beforeEach, expect, it, vi } from "vitest";
import { DialogProvider } from "~/components/ui/dialog";
import { click, getButton, renderDom, typeInto } from "~/test-utils/render";

vi.mock("~/components/doc", () => ({ DocEditor: () => null }));

import { TemplatesModal } from "../TemplatesModal";

const calls: { method: string; name?: string }[] = [];
const settle = () => act(async () => void (await new Promise((r) => setTimeout(r, 0))));

beforeEach(() => {
  calls.length = 0;
  vi.stubGlobal("fetch", vi.fn(async (url: string, init?: RequestInit) => {
    if (init?.method) calls.push({ method: init.method, ...(init.body ? JSON.parse(String(init.body)) : {}) });
    const list = url.endsWith("/templates");
    return { ok: true, json: async () => (list ? { templates: [{ id: "t1", name: "Weekly", isDefault: true }] } : { name: "Weekly", contentJson: null }) };
  }));
});

async function mount() {
  const ui = (open: boolean) => (
    <DialogProvider><TemplatesModal open={open} onClose={() => {}} collabToken={null} userName="Ada" /></DialogProvider>
  );
  const { rerender } = renderDom(ui(true));
  await settle();
  click([...document.querySelectorAll("button")].find((b) => b.textContent?.includes("Weekly"))!);
  await settle();
  return { close: () => rerender(ui(false)), name: document.querySelector<HTMLInputElement>('[aria-label="Template name"]')! };
}

it("saves a rename when the dialog closes before the pause is up", async () => {
  const { close, name } = await mount();
  typeInto(name, "Weekly n");
  typeInto(name, "Weekly notes");
  expect(calls).toEqual([]);
  close();
  await settle();
  expect(calls).toEqual([{ method: "PATCH", name: "Weekly notes" }]);
});

it("saves nothing when the name is left empty or untouched", async () => {
  const { close, name } = await mount();
  typeInto(name, " ");
  close();
  await settle();
  expect(calls).toEqual([]);
});

it("does not rename a template that was just deleted", async () => {
  const { name } = await mount();
  typeInto(name, "Weekly notes");
  click(document.querySelector('[aria-label="Delete template"]')!);
  await settle();
  click(getButton(document, "Delete"));
  await settle();
  expect(calls).toEqual([{ method: "DELETE" }]);
});
