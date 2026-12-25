// @vitest-environment jsdom
import { act, useState } from "react";
import { RouterProvider, createMemoryRouter, useNavigate, useSearchParams } from "react-router";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { click, getButton, renderDom, typeInto } from "~/test-utils/render";
import { LeaveGuard, leaveWithoutAsking } from "../leave-guard";
import { DialogProvider } from "../ui/dialog";
import { SaveBar } from "../ui/SaveBar";
import { useFormDirty } from "~/hooks/useFormDirty";

const settle = () => act(async () => void (await new Promise((r) => setTimeout(r, 0))));
const asked = () => !!document.querySelector('[role="dialog"]')?.textContent?.includes("Discard changes?");
const bar = () => document.querySelector("[data-save-bar]");
const field = () => document.querySelector<HTMLInputElement>("#name")!;
let router: ReturnType<typeof createMemoryRouter>;
let onSave = vi.fn();

function Page({ leaveOn, copied = false }: { leaveOn?: string[]; copied?: boolean }) {
  const [saved, setSaved] = useState("Ada");
  const [name, setName] = useState("Ada");
  const [saving, setSaving] = useState(false);
  const [params, setParams] = useSearchParams();
  const navigate = useNavigate();
  onSave = vi.fn(() => {
    setSaving(true);
    setTimeout(() => {
      setSaved(name);
      setSaving(false);
    }, 0);
  });
  return (
    <div id="home">
      <input id="name" value={name} onChange={(e) => setName(e.target.value)} />
      <p id="where">{params.toString()}</p>
      <button type="button" onClick={() => setParams({ side: "x" })}>Open panel</button>
      <button type="button" onClick={() => setParams({ tab: "other" })}>Other tab</button>
      <button type="button" onClick={() => leaveWithoutAsking(() => void navigate("/other"))}>Delete</button>
      <SaveBar
        dirty={copied || name !== saved}
        saving={saving}
        error={null}
        leaveOn={leaveOn}
        onDiscard={copied ? undefined : () => setName(saved)}
        onSave={onSave}
      />
    </div>
  );
}

async function mount(props: Parameters<typeof Page>[0] = {}) {
  router = createMemoryRouter(
    [
      { path: "/", element: <DialogProvider><Page {...props} /><LeaveGuard /></DialogProvider> },
      { path: "/before", element: <p>before</p> },
      { path: "/other", element: <p>other</p> },
    ],
    { initialEntries: ["/before", "/"], initialIndex: 1 },
  );
  renderDom(<RouterProvider router={router} />);
  await settle();
}
const go = async (to: string | number) => {
  act(() => void router.navigate(to as string));
  await settle();
};
const unload = () => {
  const e = new Event("beforeunload", { cancelable: true });
  window.dispatchEvent(e);
  return e.defaultPrevented;
};

describe("leaving with unsaved changes", () => {
  it.each([["a link", "/other"], ["Back", -1], ["another tab", "/?tab=other"]] as const)("asks on %s", async (_, to) => {
    await mount();
    typeInto(field(), "Ada P");
    await go(to);
    expect(asked()).toBe(true);
    expect(router.state.location.pathname + router.state.location.search).toBe("/");
    click(getButton(document, "Keep editing"));
    await settle();
    expect(field().value).toBe("Ada P");
    await go(to);
    click(getButton(document.querySelector('[role="dialog"]')!, "Discard"));
    await settle();
    expect(router.state.location.pathname + router.state.location.search).not.toBe("/");
  });

  it("asks the browser before the tab closes, only while there are edits", async () => {
    await mount();
    expect(unload()).toBe(false);
    typeInto(field(), "Ada P");
    expect(unload()).toBe(true);
  });

  it("doesn't ask without edits, for a side panel, or after a save", async () => {
    await mount();
    typeInto(field(), "Ada P");
    click(getButton(document, "Open panel"));
    await settle();
    expect(asked()).toBe(false);
    expect(document.querySelector("#where")!.textContent).toBe("side=x");
    click(getButton(document, "Save changes"));
    await settle();
    expect(bar()).toBeNull();
    expect(unload()).toBe(false);
    await go("/other");
    expect(document.body.textContent).toContain("other");
  });

  it("lets a tab switch through where the edits are kept", async () => {
    await mount({ leaveOn: [] });
    typeInto(field(), "Ada P");
    click(getButton(document, "Other tab"));
    await settle();
    expect(asked()).toBe(false);
    expect(field().value).toBe("Ada P");
  });

  it("doesn't ask for something offered to save that nobody edited", async () => {
    await mount({ copied: true });
    expect(bar()).not.toBeNull();
    await go("/other");
    expect(document.body.textContent).toContain("other");
  });

  it("lets a move that drops the edits on purpose through", async () => {
    await mount();
    typeInto(field(), "Ada P");
    click(getButton(document, "Delete"));
    await settle();
    expect(router.state.location.pathname).toBe("/other");
  });
});

describe("focus after the bar goes", () => {
  it.each(["Save changes", "Discard"])("stays with the form after %s", async (name) => {
    await mount();
    typeInto(field(), "Ada P");
    act(() => getButton(document, name).focus());
    click(getButton(document, name));
    await settle();
    expect(bar()).toBeNull();
    expect(document.activeElement?.id).toBe("home");
  });

  it("stays in the field when that is where it was", async () => {
    await mount();
    typeInto(field(), "Ada P");
    act(() => field().focus());
    typeInto(field(), "Ada");
    expect(document.activeElement).toBe(field());
  });
});

describe("a refused save", () => {
  function Form({ saving = false, error = null }: { saving?: boolean; error?: string | null }) {
    const form = useFormDirty({ saving, error });
    return (
      <form key={form.formKey} ref={form.formRef} id="form" onSubmit={(e) => e.preventDefault()}>
        <input id="name" name="name" defaultValue="Ada" />
        <SaveBar dirty={form.dirty} saving={saving} error={form.error} onDiscard={form.discard} />
      </form>
    );
  }
  const type = (v: string) => typeInto(field(), v);

  it("says why in the bar until it is discarded, and Discard keeps focus in the form", async () => {
    const view = renderDom(<Form />);
    type("Ada P");
    act(() => void document.querySelector("form")!.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true })));
    view.rerender(<Form saving />);
    view.rerender(<Form error="That name is taken." />);
    expect(bar()!.textContent).toContain("That name is taken.");
    act(() => getButton(document, "Discard").focus());
    click(getButton(document, "Discard"));
    await settle();
    expect(document.activeElement?.id).toBe("form");
    type("Ada Q");
    expect(bar()!.textContent).toContain("Unsaved changes");
  });
});

describe("two bars on a page", () => {
  beforeEach(() => {
    renderDom(<><SaveBar what="profile" dirty error={null} onDiscard={() => {}} /><SaveBar what="organization" dirty error={null} onDiscard={() => {}} /></>);
  });
  it("name what each one saves", () => {
    expect([...document.querySelectorAll("button")].map((b) => b.getAttribute("aria-label") ?? b.textContent)).toEqual([
      "Discard profile changes",
      "Save profile",
      "Discard organization changes",
      "Save organization",
    ]);
  });
});
