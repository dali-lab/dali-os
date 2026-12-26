// @vitest-environment jsdom
import { act, useState, type ReactNode } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { click, getButton, renderDom, typeInto } from "~/test-utils/render";
import { Modal, ModalFooter, ModalHeader, useDialogDirty } from "../Modal";
import { DialogProvider, useDialog } from "../ui/dialog";
import { Menu, Select } from "../ui/floating";
import { ToastProvider, useToast } from "../ui/toast";
import { Z } from "../ui/z";

beforeEach(() => vi.stubGlobal("ResizeObserver", class { observe() {} unobserve() {} disconnect() {} }));

const settle = () => act(async () => void (await new Promise((r) => setTimeout(r, 0))));
const press = async (key: string, target: Element = document.activeElement ?? document.body) => {
  act(() => void target.dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true })));
  await settle();
};
const dialogs = () => [...document.querySelectorAll('[role="dialog"][aria-modal="true"]')];
const named = (name: string) => dialogs().find((d) => d.textContent?.includes(name));
const input = (id: string) => document.querySelector<HTMLInputElement>(`#${id}`)!;

function Card({ title, onClose, children, isDirty }: { title: string; onClose: () => void; children?: ReactNode; isDirty?: boolean }) {
  return (
    <Modal open onClose={onClose} labelledBy={`${title}-id`} isDirty={isDirty}>
      <ModalHeader titleId={`${title}-id`} title={title} onClose={onClose} />
      {children}
      <ModalFooter onCancel={onClose}>
        <button type="button" onClick={onClose}>
          Save
        </button>
      </ModalFooter>
    </Modal>
  );
}

function Opener({ children, isDirty }: { children?: ReactNode; isDirty?: boolean }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button type="button" id="opener" onClick={() => setOpen(true)}>
        Open
      </button>
      {open && (
        <Card title="Outer" onClose={() => setOpen(false)} isDirty={isDirty}>
          {children}
        </Card>
      )}
    </>
  );
}

const start = (ui: ReactNode) => renderDom(<DialogProvider>{ui}</DialogProvider>);
const openIt = async () => {
  input("opener").focus();
  click(input("opener"));
  await settle();
};

describe("where focus starts and returns", () => {
  it("starts on the first control below the header, not on Close", async () => {
    start(<Opener><input id="name" /></Opener>);
    await openIt();
    expect(document.activeElement).toBe(input("name"));
  });

  it("leaves an autofocused field alone and still returns to the button", async () => {
    start(
      <Opener>
        <button type="button">First</button>
        <input id="name" autoFocus />
      </Opener>,
    );
    await openIt();
    expect(document.activeElement).toBe(input("name"));
    await press("Escape");
    expect(dialogs()).toHaveLength(0);
    expect(document.activeElement).toBe(input("opener"));
  });

  it("starts on the dialog on a touch screen, so the keyboard doesn't cover it", async () => {
    vi.stubGlobal("matchMedia", (q: string) => ({ matches: q === "(hover: none)", addEventListener() {}, removeEventListener() {} }));
    start(<Opener><input id="name" /></Opener>);
    await openIt();
    expect(document.activeElement).not.toBe(input("name"));
    expect(dialogs()[0]!.contains(document.activeElement)).toBe(true);
    vi.unstubAllGlobals();
  });

  it("returns to the menu's button when a menu row opened it", async () => {
    function Page() {
      const [open, setOpen] = useState(false);
      return (
        <>
          <Menu trigger={<button type="button" id="more">More</button>} ariaLabel="More">
            <Menu.Item onSelect={() => setOpen(true)}>Rename</Menu.Item>
          </Menu>
          {open && <Card title="Rename it" onClose={() => setOpen(false)}><input id="name" /></Card>}
        </>
      );
    }
    start(<Page />);
    input("more").focus();
    click(input("more"));
    await settle();
    const row = document.querySelector<HTMLElement>("[role=menuitem]")!;
    act(() => row.focus());
    click(row);
    await settle();
    expect(dialogs()[0]!.contains(document.activeElement)).toBe(true);
    await press("Escape");
    expect(document.activeElement).toBe(input("more"));
  });
});

describe("Escape", () => {
  it("closes only the dialog on top, however often the one below re-renders", async () => {
    function Outer() {
      const [open, setOpen] = useState(true);
      const [inner, setInner] = useState(false);
      const [, tick] = useState(0);
      if (!open) return null;
      return (
        <Card title="Outer" onClose={() => setOpen(false)}>
          <button type="button" onClick={() => setInner(true)}>Inside</button>
          <button type="button" onClick={() => tick((n) => n + 1)}>Tick</button>
          {inner && <Card title="Inner" onClose={() => setInner(false)} />}
        </Card>
      );
    }
    start(<Outer />);
    await settle();
    click(getButton(document, "Inside"));
    await settle();
    click(getButton(document, "Tick"));
    await press("Escape");
    expect(named("Inner")).toBeUndefined();
    expect(named("Outer")).toBeTruthy();
    await press("Escape");
    expect(dialogs()).toHaveLength(0);
  });

  it("answers a confirm asked over a dialog, and keeps the dialog", async () => {
    const answer = vi.fn();
    function Ask() {
      const dialog = useDialog();
      return <button type="button" onClick={() => void dialog.confirm({ title: "Sure?" }).then(answer)}>Ask</button>;
    }
    start(<Opener><Ask /></Opener>);
    await openIt();
    click(getButton(document, "Ask"));
    await settle();
    await press("Escape");
    expect(answer).toHaveBeenCalledWith(false);
    expect(dialogs()).toHaveLength(1);
  });

  it("closes an open list in the dialog before the dialog", async () => {
    start(<Opener><Select ariaLabel="Term" value="a" onChange={() => {}} options={[{ value: "a", label: "A" }]} /></Opener>);
    await openIt();
    click(document.querySelector('[aria-label="Term"]')!);
    await settle();
    expect(document.querySelector('[role="listbox"]')).not.toBeNull();
    await press("Escape");
    expect(document.querySelector('[role="listbox"]')).toBeNull();
    expect(dialogs()).toHaveLength(1);
  });
});

describe("typed work", () => {
  const closers: [string, () => Promise<void>][] = [
    ["Escape", () => press("Escape")],
    ["the X", async () => click(document.querySelector('[aria-label="Close"]')!)],
    ["Cancel", async () => click(getButton(document, "Cancel"))],
    ["the backdrop", async () => act(() => void dialogs()[0]!.dispatchEvent(new MouseEvent("mousedown", { bubbles: true })))],
  ];

  it.each(closers)("asks before %s drops it, and keeps it when told to", async (_, close) => {
    start(<Opener><input id="name" defaultValue="" /></Opener>);
    await openIt();
    typeInto(input("name"), "Ada");
    await close();
    await settle();
    expect(named("Discard changes?")).toBeTruthy();
    click(getButton(document, "Keep editing"));
    await settle();
    expect(input("name").value).toBe("Ada");
    await close();
    await settle();
    click(getButton(document, "Discard"));
    await settle();
    expect(dialogs()).toHaveLength(0);
  });

  it("closes at once when nothing was typed, or it was typed back", async () => {
    start(<Opener><input id="name" defaultValue="" /></Opener>);
    await openIt();
    typeInto(input("name"), "Ada");
    typeInto(input("name"), "");
    await press("Escape");
    expect(dialogs()).toHaveLength(0);
  });

  it("doesn't count a search box, or ask when the dialog opts out or saves", async () => {
    const view = start(<Opener><input id="find" type="search" /></Opener>);
    await openIt();
    typeInto(input("find"), "x");
    await press("Escape");
    expect(dialogs()).toHaveLength(0);
    view.unmount();

    start(<Opener isDirty={false}><input id="name" /></Opener>);
    await openIt();
    typeInto(input("name"), "x");
    await press("Escape");
    expect(dialogs()).toHaveLength(0);

    await openIt();
    typeInto(input("name"), "x");
    click(getButton(document, "Save"));
    await settle();
    expect(dialogs()).toHaveLength(0);
  });

  it("asks when a form inside reports edits that aren't typing", async () => {
    function Picker() {
      const [picked, setPicked] = useState(false);
      useDialogDirty(picked);
      return <button type="button" onClick={() => setPicked(true)}>Pick</button>;
    }
    start(<Opener><Picker /></Opener>);
    await openIt();
    click(getButton(document, "Pick"));
    await press("Escape");
    expect(named("Discard changes?")).toBeTruthy();
  });
});

describe("prompt", () => {
  it("ties its error to the field and says it out loud", async () => {
    function Ask() {
      const dialog = useDialog();
      return (
        <button type="button" onClick={() => void dialog.prompt({ title: "Rename", validate: (v) => (v ? null : "Enter a name.") })}>
          Ask
        </button>
      );
    }
    start(<Ask />);
    click(getButton(document, "Ask"));
    await settle();
    const field = document.querySelector<HTMLInputElement>('[role="dialog"] input')!;
    expect(document.activeElement).toBe(field);
    act(() => void field.form!.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true })));
    await settle();
    const alert = document.querySelector('[role="alert"]')!;
    expect(alert.textContent).toBe("Enter a name.");
    expect(field.getAttribute("aria-describedby")).toContain(alert.id);
    expect(field.getAttribute("aria-invalid")).toBe("true");
  });
});

describe("toasts", () => {
  it("show above dialogs", async () => {
    function Fail() {
      const toast = useToast();
      return <button type="button" onClick={() => toast.error("No.")}>Fail</button>;
    }
    renderDom(<ToastProvider><Fail /></ToastProvider>);
    click(getButton(document, "Fail"));
    const layer = (name: string) => Number(/\d+/.exec(name)![0]);
    expect(document.querySelector("[data-toasts]")!.className).toContain(Z.toast);
    expect(layer(Z.toast)).toBeGreaterThan(layer(Z.modal));
  });
});
