// @vitest-environment jsdom
import { act, useState } from "react";
import { RouterProvider, createMemoryRouter, useNavigate, useSearchParams } from "react-router";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { click, getButton, renderDom, typeInto } from "~/test-utils/render";
import { LeaveGuard, leaveWithoutAsking, leavesPage } from "../leave-guard";
import { DialogProvider } from "../ui/dialog";
import { SaveBar } from "../ui/SaveBar";
import { useFormDirty } from "~/hooks/useFormDirty";

const settle = () => act(async () => void (await new Promise((r) => setTimeout(r, 0))));
const asked = () => !!document.querySelector('[role="dialog"]')?.textContent?.includes("Save your changes?");
const bar = () => document.querySelector("[data-save-bar]");
const field = () => document.querySelector<HTMLInputElement>("#name")!;
let router: ReturnType<typeof createMemoryRouter>;
let onSave = vi.fn();

function Page({ leaveOn, copied = false, refused = false }: { leaveOn?: string[]; copied?: boolean; refused?: boolean }) {
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState("Ada");
  const [name, setName] = useState("Ada");
  const [saving, setSaving] = useState(false);
  const [params, setParams] = useSearchParams();
  const navigate = useNavigate();
  onSave = vi.fn(() => {
    setSaving(true);
    setTimeout(() => {
      if (refused) setError("That name is taken.");
      else setSaved(name);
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
        error={error}
        changed={["Name"]}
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
    click(getButton(document, "Leave without saving"));
    await settle();
    expect(router.state.location.pathname + router.state.location.search).not.toBe("/");
  });

  it("names what changed, and saves before it leaves", async () => {
    await mount();
    typeInto(field(), "Ada P");
    await go(-1);
    expect(document.querySelector('[role="dialog"]')!.textContent).toContain(
      "You changed “Name”. If you leave without saving, those changes are lost.",
    );
    click(getButton(document, "Save and leave"));
    expect(router.state.location.pathname).toBe("/");
    await settle();
    await settle();
    expect(router.state.location.pathname).toBe("/before");
  });

  it("stays, with the reason in the bar, when the save is refused", async () => {
    await mount({ refused: true });
    typeInto(field(), "Ada P");
    await go("/other");
    click(getButton(document, "Save and leave"));
    await settle();
    await settle();
    await new Promise((r) => setTimeout(r, 350));
    await settle();
    expect(router.state.location.pathname).toBe("/");
    expect(bar()!.textContent).toContain("That name is taken.");
    await go("/other");
    expect(asked()).toBe(true);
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

describe("a form that submits itself", () => {
  function FormPage() {
    const [saving, setSaving] = useState(false);
    const form = useFormDirty({ saving, error: null });
    return (
      <form
        key={form.formKey}
        ref={form.formRef}
        onSubmit={(e) => {
          e.preventDefault();
          setSaving(true);
          setTimeout(() => setSaving(false), 0);
        }}
      >
        <label htmlFor="name">First name</label>
        <input id="name" name="name" defaultValue="Ada" required />
        <SaveBar dirty={form.dirty} changed={form.changed} saving={saving} error={form.error} onDiscard={form.discard} />
      </form>
    );
  }
  const open = async () => {
    router = createMemoryRouter([
      { path: "/", element: <DialogProvider><FormPage /><LeaveGuard /></DialogProvider> },
      { path: "/other", element: <p>other</p> },
    ]);
    renderDom(<RouterProvider router={router} />);
    await settle();
  };

  it("names the edited field by its label and saves through the form", async () => {
    await open();
    typeInto(field(), "Ada P");
    await go("/other");
    expect(document.querySelector('[role="dialog"]')!.textContent).toContain("You changed “First name”.");
    click(getButton(document, "Save and leave"));
    await settle();
    await settle();
    expect(router.state.location.pathname).toBe("/other");
  });

  it("stays when a field isn't filled in", async () => {
    await open();
    typeInto(field(), "");
    await go("/other");
    click(getButton(document, "Save and leave"));
    await settle();
    expect(router.state.location.pathname).toBe("/");
    expect(field().value).toBe("");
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

describe("leavesPage", () => {
  const at = (path: string) => {
    const url = new URL(path, "https://os.test");
    return { pathname: url.pathname, search: url.search, hash: url.hash, state: null, key: path };
  };
  const leaves = (to: string, params?: string[]) =>
    leavesPage(params)({ currentLocation: at("/forms/f1?tab=settings&side=task:1"), nextLocation: at(to) });

  it("counts another page or page tab, not a panel or a section link", () => {
    expect(leaves("/forms/f2?tab=settings")).toBe(true);
    expect(leaves("/forms/f1?tab=responses&side=task:1")).toBe(true);
    expect(leaves("/forms/f1?tab=settings")).toBe(false);
    expect(leaves("/forms/f1?tab=settings&side=task:2#who")).toBe(false);
  });

  it("counts only the search params it is given", () => {
    expect(leaves("/forms/f1?tab=responses&side=task:1", ["side"])).toBe(false);
    expect(leaves("/forms/f1?tab=settings", ["side"])).toBe(true);
  });
});
