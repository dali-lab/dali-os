// @vitest-environment jsdom
import { expect, it, vi } from "vitest";
import { click, renderDom } from "~/test-utils/render";
import { BesideContext, OpenBesideButton } from "../beside";
import { ProcessLinkPill } from "../ProcessLinkPill";

const doc = { id: "d1", type: "doc", href: "/documents/d1", name: "Notes" } as never;

it("opens a document to the side without opening its row", () => {
  const open = vi.fn();
  const row = vi.fn();
  const { container } = renderDom(
    <BesideContext.Provider value={{ open, activeId: null }}><div onClick={row}><OpenBesideButton item={doc} /></div></BesideContext.Provider>,
  );
  click(container.querySelector("[aria-label^='Open to the side']")!);
  expect(open).toHaveBeenCalledWith(doc);
  expect(row).not.toHaveBeenCalled();
});

it("has no side button where nothing opens to the side", () => {
  const { container } = renderDom(<BesideContext.Provider value={{ open: null, activeId: null }}><OpenBesideButton item={doc} /></BesideContext.Provider>);
  expect(container.querySelector("button")).toBeNull();
});

it("shows a linked process as a tag that can be pressed", () => {
  const { container } = renderDom(<ProcessLinkPill label="Spring hiring" href="/hiring" />);
  expect(container.querySelector("button")!.textContent).toBe("Spring hiring");
});
