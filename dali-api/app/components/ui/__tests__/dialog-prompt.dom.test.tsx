// @vitest-environment jsdom
import { afterEach, describe, expect, it } from "vitest";
import { act, createElement, useEffect } from "react";
import { createRoot, type Root } from "react-dom/client";
import { DialogProvider, useDialog, type PromptOptions } from "../dialog";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let container: HTMLDivElement;
let root: Root;
let answer: Promise<string | null>;

function Ask({ opts }: { opts: PromptOptions }) {
  const dialog = useDialog();
  useEffect(() => {
    answer = dialog.prompt(opts);
  }, [dialog, opts]);
  return null;
}

function open(opts: PromptOptions) {
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
  act(() => root.render(createElement(DialogProvider, null, createElement(Ask, { opts }))));
}

afterEach(() => {
  act(() => root.unmount());
  container.remove();
});

const typeInto = (el: HTMLInputElement | HTMLTextAreaElement, value: string) => {
  const proto = el instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
  act(() => {
    Object.getOwnPropertyDescriptor(proto, "value")!.set!.call(el, value);
    el.dispatchEvent(new Event("input", { bubbles: true }));
  });
};

describe("prompt dialog", () => {
  it("asks in a single-line field by default", () => {
    open({ title: "Rename", label: "Name" });
    expect(document.body.querySelector("input[type=text]")).toBeTruthy();
    expect(document.body.querySelector("textarea")).toBeNull();
  });

  it("asks in a multi-line box and returns what was typed, line breaks included", async () => {
    open({ title: "Return with a note", label: "Note", multiline: true, confirmLabel: "Return" });
    const box = document.body.querySelector("textarea")!;
    expect(box).toBeTruthy();
    typeInto(box, "Cut off.\nAdd the whole slip.");
    const confirm = [...document.body.querySelectorAll("button")].find((b) => b.textContent === "Return")!;
    await act(async () => confirm.click());
    expect(await answer).toBe("Cut off.\nAdd the whole slip.");
  });
});
