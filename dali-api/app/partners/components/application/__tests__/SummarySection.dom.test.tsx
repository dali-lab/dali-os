// @vitest-environment jsdom
import { act } from "react";
import { createRoutesStub } from "react-router";
import { beforeEach, expect, it, vi } from "vitest";
import { getButton, renderDom, typeInto } from "~/test-utils/render";
import { SummarySection } from "../SummarySection";

const sent = vi.fn();
let refuse = false;

async function mount(canEdit = true) {
  const app = { summary: "Old words" as string | null, targetTerms: [{ termId: "t1" }, { termId: "t2" }] };
  const Stub = createRoutesStub([
    {
      path: "/",
      loader: () => ({ ...app }),
      Component: (({ loaderData }: { loaderData: typeof app }) => <SummarySection application={loaderData} canEdit={canEdit} />) as never,
      HydrateFallback: () => null,
      action: async ({ request }) => {
        const form = await request.formData();
        sent([...form.entries()]);
        if (refuse) return { error: "One of those terms no longer exists." };
        app.summary = String(form.get("summary"));
        return { ok: true };
      },
    },
  ]);
  const { container } = renderDom(<Stub />);
  await settle();
  return container;
}
const settle = () => act(async () => void (await new Promise((r) => setTimeout(r, 20))));
const field = (c: HTMLElement) => c.querySelector("textarea")!;
const bar = (c: HTMLElement) => c.querySelector("[data-save-bar]");

beforeEach(() => {
  sent.mockReset();
  refuse = false;
});

it("offers to save only once the summary changes, and Discard puts it back", async () => {
  const c = await mount();
  expect(bar(c)).toBeNull();
  typeInto(field(c), "New words");
  expect(bar(c)).not.toBeNull();
  act(() => getButton(c, "Discard").click());
  expect(field(c).value).toBe("Old words");
  expect(bar(c)).toBeNull();
});

it("saves the summary with every target term, then puts the bar away", async () => {
  const c = await mount();
  typeInto(field(c), "New words");
  act(() => getButton(c, "Save changes").click());
  await settle();
  expect(sent).toHaveBeenCalledWith([["intent", "details"], ["targetTermId", "t1"], ["targetTermId", "t2"], ["summary", "New words"]]);
  expect(field(c).value).toBe("New words");
  expect(bar(c)).toBeNull();
});

it("keeps the words and says why when the save is refused", async () => {
  refuse = true;
  const c = await mount();
  typeInto(field(c), "New words");
  act(() => getButton(c, "Save changes").click());
  await settle();
  expect(bar(c)!.textContent).toContain("One of those terms no longer exists.");
  expect(field(c).value).toBe("New words");
});

it("only shows the words to someone who can't edit", async () => {
  const c = await mount(false);
  expect(c.textContent).toContain("Old words");
  expect(c.querySelector("textarea, button")).toBeNull();
});
