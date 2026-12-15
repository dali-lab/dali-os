// @vitest-environment jsdom
import { act } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { click, renderDom } from "~/test-utils/render";

const insertAdminSignature = vi.fn();
vi.mock("~/components/doc", () => ({
  DocEditor: () => null,
  insertSigningField: vi.fn(),
  insertVariable: vi.fn(),
  insertAdminSignature: (...args: unknown[]) => insertAdminSignature(...args),
}));
vi.mock("~/components/editor/ManagedEditorShell", () => ({
  ManagedEditorShell: () => null,
  RestoreVersionButton: () => null,
}));
vi.mock("~/signing/routes/core.agreements.$id", () => ({}));

import { AdminSignatureButton } from "./SigningDocumentDetail";

const PEOPLE = [
  { userId: "u1", name: "Ada Lovelace", email: "ada@example.edu" },
  { userId: "u2", name: "Grace Hopper", email: "grace@example.edu" },
];

function typeInto(input: HTMLInputElement, value: string) {
  const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, "value")!.set!;
  act(() => {
    setter.call(input, value);
    input.dispatchEvent(new Event("input", { bubbles: true }));
  });
}

const flush = () => act(async () => { await vi.advanceTimersByTimeAsync(300); });
const input = () => document.querySelector<HTMLInputElement>("input[role='combobox']")!;
const options = () => Array.from(document.querySelectorAll<HTMLButtonElement>("button[role='option']"));

function makeEditor() {
  return { focus: vi.fn() } as never;
}

describe("AdminSignatureButton", () => {
  const fetchMock = vi.fn();

  beforeEach(() => {
    vi.useFakeTimers();
    insertAdminSignature.mockClear();
    fetchMock.mockReset();
    fetchMock.mockResolvedValue({ json: async () => ({ results: PEOPLE }) });
    vi.stubGlobal("fetch", fetchMock);
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it("searches the people endpoint and inserts the picked signatory", async () => {
    const editor = makeEditor();
    const { container } = renderDom(<AdminSignatureButton editor={editor} />);
    click(container.querySelector("button")!);
    typeInto(input(), "ada");
    await flush();

    expect(fetchMock).toHaveBeenCalledWith("/api/agreements/people?q=ada", { credentials: "include" });
    expect(options().map((o) => o.textContent)).toEqual([
      expect.stringContaining("Ada Lovelace"),
      expect.stringContaining("Grace Hopper"),
    ]);

    const row = options()[0];
    act(() => {
      row.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true, button: 0 }));
      row.dispatchEvent(new MouseEvent("mousedown", { bubbles: true, button: 0 }));
    });
    click(row);
    expect(insertAdminSignature).toHaveBeenCalledWith(editor, { userId: "u1", name: "Ada Lovelace" });
    expect(document.querySelector("input[role='combobox']")).toBeNull();
  });

  it("does not search for a query under two characters", async () => {
    const { container } = renderDom(<AdminSignatureButton editor={makeEditor()} />);
    click(container.querySelector("button")!);
    typeInto(input(), "a");
    await flush();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("disables the trigger without an editor", () => {
    const { container } = renderDom(<AdminSignatureButton editor={null} />);
    expect(container.querySelector("button")!.disabled).toBe(true);
  });
});
